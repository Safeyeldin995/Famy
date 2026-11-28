-- Push + email delivery, made honest and visible to the admin.
--
-- Production facts on 28 Nov 2026: device_push_tokens and push_subscriptions
-- had 0 rows, yet every notification_outbox row read 'sent', because the
-- push worker marked "no device to push to" as sent. Nobody received a push
-- and nobody could see that. This migration:
--   1. adds honest outbox statuses (no_device, opted_out) and per-row
--      delivery counts, and records an outbox row even when the recipient
--      turned that category off (status opted_out), so the admin log is
--      complete;
--   2. stores Expo push tickets so the worker can read Expo receipts later
--      (DeviceNotRegistered revokes the token, InvalidCredentials and other
--      receipt errors fail the row with a readable code);
--   3. adds a transactional email channel: per-user email preferences, an
--      email outbox filled by a trigger for the important notification types,
--      a ticket-authenticated pg_net -> website worker call, and an
--      "email configured" status the website reports back;
--   4. adds admin RPCs for the «الإشعارات» page: delivery log (push / email /
--      in-app), overview counts, test notification, email retry;
--   5. adds campaign audience segments;
--   6. counts email failures in the monitoring summary that feeds «مشاكل».
-- No user data is deleted or rewritten.

-- ---------------------------------------------------------------------------
-- 1. Push outbox: honest statuses and delivery counts
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_outbox
  DROP CONSTRAINT IF EXISTS notification_outbox_status_check;
ALTER TABLE public.notification_outbox
  ADD CONSTRAINT notification_outbox_status_check
  CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'dead', 'no_device', 'opted_out'));

ALTER TABLE public.notification_outbox
  ADD COLUMN IF NOT EXISTS delivery jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.notification_outbox.delivery IS
  'Per-attempt counts written by the push worker: web_ok, web_failed, expo_ok, expo_failed, devices.';

-- Same gate as before (recipient preference + campaign channel_push), but an
-- opted-out notification is now recorded as status opted_out instead of being
-- silently skipped. claim_notification_outbox_batch only claims queued/failed,
-- so opted_out rows are never sent.
CREATE OR REPLACE FUNCTION public.tg_enqueue_notification_outbox()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pref RECORD;
  v_push_enabled boolean;
BEGIN
  SELECT * INTO v_pref FROM public.notification_preferences WHERE user_id = NEW.user_id;
  IF NOT FOUND THEN
    v_push_enabled := (NEW.category <> 'campaign');
  ELSE
    v_push_enabled := CASE NEW.category
      WHEN 'booking' THEN v_pref.booking_push
      WHEN 'chat' THEN v_pref.chat_push
      WHEN 'reminder' THEN v_pref.reminder_push
      WHEN 'support' THEN v_pref.support_push
      WHEN 'campaign' THEN v_pref.campaign_push
      ELSE true
    END;
  END IF;

  IF v_push_enabled AND NEW.category = 'campaign' AND NEW.campaign_id IS NOT NULL THEN
    v_push_enabled := EXISTS (
      SELECT 1 FROM public.notification_campaigns c WHERE c.id = NEW.campaign_id AND c.channel_push
    );
  END IF;

  INSERT INTO public.notification_outbox (idempotency_key, recipient_user_id, notification_id, status, processed_at)
  VALUES (
    NEW.id::text,
    NEW.user_id,
    NEW.id,
    CASE WHEN v_push_enabled THEN 'queued' ELSE 'opted_out' END,
    CASE WHEN v_push_enabled THEN NULL ELSE now() END
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.tg_enqueue_notification_outbox() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Expo push tickets (receipts are checked by the worker ~15 min later)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_push_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outbox_id uuid NOT NULL REFERENCES public.notification_outbox(id) ON DELETE CASCADE,
  ticket_id text NOT NULL UNIQUE,
  token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  checked_at timestamptz,
  receipt_status text CHECK (receipt_status IN ('ok', 'error')),
  error_code text
);
CREATE INDEX IF NOT EXISTS idx_notification_push_tickets_unchecked
  ON public.notification_push_tickets (created_at) WHERE checked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notification_push_tickets_outbox
  ON public.notification_push_tickets (outbox_id);

ALTER TABLE public.notification_push_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_push_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_push_tickets TO service_role;

-- Worker-only: apply one Expo receipt. A DeviceNotRegistered receipt revokes
-- the token. When every ticket of an outbox row came back with an error and
-- no web push succeeded, the row is failed with the receipt's error code so
-- the admin sees e.g. InvalidCredentials (Android FCM key missing in EAS).
CREATE OR REPLACE FUNCTION public.apply_push_ticket_receipt(
  p_ticket_id text,
  p_status text,
  p_error_code text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.notification_push_tickets%ROWTYPE;
  v_code text := NULLIF(left(regexp_replace(COALESCE(p_error_code, ''), '[^A-Za-z0-9_]', '', 'g'), 60), '');
BEGIN
  IF p_status NOT IN ('ok', 'error') THEN
    RAISE EXCEPTION 'invalid receipt status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.notification_push_tickets
  SET checked_at = now(),
      receipt_status = p_status,
      error_code = CASE WHEN p_status = 'error' THEN COALESCE(v_code, 'unknown') END
  WHERE ticket_id = p_ticket_id
    AND checked_at IS NULL
  RETURNING * INTO v_ticket;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_status = 'error' AND v_code = 'DeviceNotRegistered' THEN
    UPDATE public.device_push_tokens
    SET revoked_at = now()
    WHERE token = v_ticket.token AND revoked_at IS NULL;
  END IF;

  IF p_status = 'error' THEN
    UPDATE public.notification_outbox o
    SET status = 'dead',
        last_error_safe = 'receipt:' || COALESCE(v_code, 'unknown'),
        processed_at = now()
    WHERE o.id = v_ticket.outbox_id
      AND o.status = 'sent'
      AND COALESCE((o.delivery->>'web_ok')::int, 0) = 0
      AND NOT EXISTS (
        SELECT 1 FROM public.notification_push_tickets t
        WHERE t.outbox_id = o.id
          AND (t.receipt_status IS DISTINCT FROM 'error')
      );
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_push_ticket_receipt(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_push_ticket_receipt(text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Email channel
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS booking_email boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS reminder_email boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS provider_email boolean NOT NULL DEFAULT true;

-- Which notification types also go out by email, and which preference gates
-- each one. Everything else stays push + in-app only.
CREATE OR REPLACE FUNCTION public.famy_email_preference_for_type(p_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_type IN (
      'booking_confirmed', 'booking_request', 'booking_declined', 'booking_expired',
      'booking_cancelled', 'booking_cancelled_by_you', 'payment_received',
      'wallet_credited', 'wallet_lesson_refund', 'lesson_report_ready'
    ) THEN 'booking_email'
    WHEN p_type IN ('booking_reminder') THEN 'reminder_email'
    WHEN p_type IN (
      'provider_onboarding_approved', 'provider_onboarding_needs_changes',
      'provider_onboarding_rejected'
    ) THEN 'provider_email'
    WHEN p_type = 'admin_test' THEN 'always'
    ELSE NULL
  END;
$$;
REVOKE ALL ON FUNCTION public.famy_email_preference_for_type(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.famy_email_preference_for_type(text) TO authenticated, service_role;

-- A real, deliverable address for a user, or NULL. Phone sign-ups get a
-- synthetic phone-…@famio.local auth email and deleted accounts get
-- deleted-…@famio.local; neither can receive mail.
CREATE OR REPLACE FUNCTION public.famy_user_delivery_email(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.email
  FROM (
    SELECT lower(btrim(pr.email)) AS email, 1 AS rank
    FROM public.profiles pr
    WHERE pr.id = p_user_id
    UNION ALL
    SELECT lower(btrim(u.email)), 2
    FROM auth.users u
    WHERE u.id = p_user_id
      AND u.email_confirmed_at IS NOT NULL
  ) e
  WHERE e.email IS NOT NULL
    AND e.email <> ''
    AND e.email !~ '@famio\.local$'
    AND e.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ORDER BY e.rank
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.famy_user_delivery_email(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_user_delivery_email(uuid) TO service_role;

CREATE TABLE IF NOT EXISTS public.notification_email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL UNIQUE REFERENCES public.notifications(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'processing', 'sent', 'failed', 'dead', 'no_email', 'opted_out', 'not_configured'
  )),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  processing_started_at timestamptz,
  last_error_safe text,
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_notification_email_outbox_due
  ON public.notification_email_outbox (next_attempt_at) WHERE status IN ('queued', 'failed');
CREATE INDEX IF NOT EXISTS idx_notification_email_outbox_recipient
  ON public.notification_email_outbox (recipient_user_id);
CREATE INDEX IF NOT EXISTS idx_notification_email_outbox_created
  ON public.notification_email_outbox (created_at DESC);

ALTER TABLE public.notification_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_email_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_email_outbox TO service_role;

CREATE OR REPLACE FUNCTION public.tg_enqueue_notification_email()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pref_column text := public.famy_email_preference_for_type(NEW.type);
  v_pref RECORD;
  v_enabled boolean := true;
  v_status text;
BEGIN
  IF v_pref_column IS NULL THEN
    RETURN NEW;
  END IF;

  IF v_pref_column <> 'always' THEN
    SELECT * INTO v_pref FROM public.notification_preferences WHERE user_id = NEW.user_id;
    IF FOUND THEN
      v_enabled := CASE v_pref_column
        WHEN 'booking_email' THEN v_pref.booking_email
        WHEN 'reminder_email' THEN v_pref.reminder_email
        WHEN 'provider_email' THEN v_pref.provider_email
        ELSE true
      END;
    END IF;
  END IF;

  v_status := CASE
    WHEN NOT v_enabled THEN 'opted_out'
    WHEN public.famy_user_delivery_email(NEW.user_id) IS NULL THEN 'no_email'
    ELSE 'queued'
  END;

  INSERT INTO public.notification_email_outbox (notification_id, recipient_user_id, status, processed_at)
  VALUES (NEW.id, NEW.user_id, v_status, CASE WHEN v_status = 'queued' THEN NULL ELSE now() END)
  ON CONFLICT (notification_id) DO NOTHING;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.tg_enqueue_notification_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notifications_enqueue_email ON public.notifications;
CREATE TRIGGER trg_notifications_enqueue_email AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.tg_enqueue_notification_email();

-- Worker-only: claim due email rows with everything needed to render them.
CREATE OR REPLACE FUNCTION public.claim_notification_email_batch(
  p_batch_size int DEFAULT 25,
  p_stale_minutes int DEFAULT 5
)
RETURNS TABLE (
  id uuid,
  notification_id uuid,
  recipient_user_id uuid,
  attempts int,
  to_email text,
  recipient_name text,
  locale text,
  type text,
  title_ar text,
  title_en text,
  body_ar text,
  body_en text,
  deep_link text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH claimed AS (
    UPDATE public.notification_email_outbox o
    SET status = 'processing', processing_started_at = now()
    FROM (
      SELECT e.id
      FROM public.notification_email_outbox e
      WHERE (e.status IN ('queued', 'failed') AND e.next_attempt_at <= now())
         OR (e.status = 'processing'
             AND e.processing_started_at <= now() - make_interval(mins => GREATEST(p_stale_minutes, 1)))
      ORDER BY e.next_attempt_at ASC
      LIMIT GREATEST(LEAST(COALESCE(p_batch_size, 25), 100), 1)
      FOR UPDATE SKIP LOCKED
    ) c
    WHERE o.id = c.id
    RETURNING o.id, o.notification_id, o.recipient_user_id, o.attempts
  )
  SELECT
    c.id,
    c.notification_id,
    c.recipient_user_id,
    c.attempts,
    public.famy_user_delivery_email(c.recipient_user_id),
    pr.full_name,
    CASE WHEN pr.locale = 'en' THEN 'en' ELSE 'ar' END,
    n.type,
    COALESCE(n.title_ar, n.title),
    COALESCE(n.title_en, n.title),
    COALESCE(n.body_ar, n.body),
    COALESCE(n.body_en, n.body),
    n.deep_link
  FROM claimed c
  JOIN public.notifications n ON n.id = c.notification_id
  LEFT JOIN public.profiles pr ON pr.id = c.recipient_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_email_batch(int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_email_batch(int, int) TO service_role;

-- Worker-only: write one send result. Retryable errors back off (2^n minutes,
-- capped at 60) and die after 5 attempts.
CREATE OR REPLACE FUNCTION public.complete_notification_email(
  p_id uuid,
  p_result text,
  p_error text DEFAULT NULL,
  p_provider_message_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempts int;
  v_error text := NULLIF(left(regexp_replace(COALESCE(p_error, ''), '[^A-Za-z0-9_:. -]', '', 'g'), 120), '');
BEGIN
  IF p_result NOT IN ('sent', 'retry', 'dead', 'no_email', 'not_configured') THEN
    RAISE EXCEPTION 'invalid email result' USING ERRCODE = '22023';
  END IF;

  SELECT attempts + 1 INTO v_attempts
  FROM public.notification_email_outbox
  WHERE id = p_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_result = 'retry' AND v_attempts < 5 THEN
    UPDATE public.notification_email_outbox
    SET status = 'failed',
        attempts = v_attempts,
        last_error_safe = COALESCE(v_error, 'send_error'),
        next_attempt_at = now() + make_interval(mins => LEAST(60, power(2, v_attempts)::int))
    WHERE id = p_id;
    RETURN;
  END IF;

  UPDATE public.notification_email_outbox
  SET status = CASE WHEN p_result = 'retry' THEN 'dead' ELSE p_result END,
      attempts = v_attempts,
      last_error_safe = CASE WHEN p_result = 'sent' THEN NULL ELSE COALESCE(v_error, last_error_safe) END,
      provider_message_id = CASE
        WHEN p_result = 'sent' THEN NULLIF(left(COALESCE(p_provider_message_id, ''), 120), '')
        ELSE provider_message_id
      END,
      processed_at = now()
  WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_notification_email(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_notification_email(uuid, text, text, text) TO service_role;

-- The website reports whether email sending is configured (API key + sender).
-- Only the boolean and the sender's domain are stored; never the key.
INSERT INTO public.settings (key, value)
VALUES ('email_delivery_status', jsonb_build_object('configured', false, 'checked_at', NULL, 'from_domain', NULL))
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.record_email_delivery_status(p_configured boolean, p_from_domain text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.settings (key, value, updated_at)
  VALUES (
    'email_delivery_status',
    jsonb_build_object(
      'configured', COALESCE(p_configured, false),
      'checked_at', now(),
      'from_domain', NULLIF(left(regexp_replace(COALESCE(p_from_domain, ''), '[^a-z0-9.-]', '', 'g'), 120), '')
    ),
    now()
  )
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.record_email_delivery_status(boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_email_delivery_status(boolean, text) TO service_role;

-- pg_net -> website worker call, authenticated by a single-use ticket
-- (same pattern as the online presence poller; no shared secret).
CREATE TABLE IF NOT EXISTS public.notification_email_worker_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz NULL
);
ALTER TABLE public.notification_email_worker_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_email_worker_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_email_worker_tickets TO service_role;

INSERT INTO public.settings (key, value)
VALUES ('email_worker', jsonb_build_object('url', 'https://famy-chi.vercel.app/api/notifications/email-worker'))
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.claim_notification_email_worker_ticket(p_ticket uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_ticket IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.notification_email_worker_tickets
  SET used_at = now()
  WHERE id = p_ticket
    AND used_at IS NULL
    AND created_at >= now() - interval '2 minutes';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_email_worker_ticket(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_email_worker_ticket(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.famy_invoke_email_worker()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_ticket uuid;
BEGIN
  DELETE FROM public.notification_email_worker_tickets
  WHERE created_at < now() - interval '1 day';

  IF NOT EXISTS (
    SELECT 1 FROM public.notification_email_outbox e
    WHERE (e.status IN ('queued', 'failed') AND e.next_attempt_at <= now())
       OR (e.status = 'processing' AND e.processing_started_at <= now() - interval '5 minutes')
  ) THEN
    RETURN;
  END IF;

  SELECT NULLIF(btrim(s.value->>'url'), '') INTO v_url
  FROM public.settings s
  WHERE s.key = 'email_worker';

  IF v_url IS NULL OR v_url !~ '^https://[^/?#]+/api/notifications/email-worker$' THEN
    RAISE NOTICE 'famy_invoke_email_worker skipped: settings.email_worker.url missing or invalid';
    RETURN;
  END IF;

  INSERT INTO public.notification_email_worker_tickets DEFAULT VALUES
  RETURNING id INTO v_ticket;

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('ticket', v_ticket),
    timeout_milliseconds := 25000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.famy_invoke_email_worker() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_invoke_email_worker() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'famy-send-email-notifications') THEN
      PERFORM cron.unschedule('famy-send-email-notifications');
    END IF;
    PERFORM cron.schedule(
      'famy-send-email-notifications',
      '* * * * *',
      'SELECT public.famy_invoke_email_worker();'
    );
  ELSE
    RAISE NOTICE 'famy-send-email-notifications not scheduled: pg_cron and pg_net are required';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'email worker cron scheduling skipped (%)', SQLERRM;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Admin RPCs for «الإشعارات»
-- ---------------------------------------------------------------------------

-- Delivery log across push, email and in-app. p_status 'failures' means
-- failed + dead (the «مشاكل» rule). Phone search accepts Arabic digits.
CREATE OR REPLACE FUNCTION public.admin_notification_log(
  p_channel text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_since timestamptz DEFAULT NULL,
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit int := GREATEST(1, LEAST(COALESCE(p_limit, 50), 200));
  v_offset int := GREATEST(COALESCE(p_offset, 0), 0);
  v_search text := translate(
    btrim(COALESCE(p_search, '')),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  v_digits text;
  v_norm text;
  v_total bigint;
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF p_channel IS NOT NULL AND p_channel NOT IN ('push', 'email', 'in_app') THEN
    RAISE EXCEPTION 'invalid channel' USING ERRCODE = '22023';
  END IF;

  v_digits := regexp_replace(v_search, '\D', '', 'g');
  v_norm := CASE
    WHEN v_digits LIKE '0020%' THEN substr(v_digits, 3)
    WHEN v_digits LIKE '0%' THEN '20' || substr(v_digits, 2)
    ELSE v_digits
  END;

  WITH entries AS (
    SELECT o.id, 'push'::text AS channel, o.status, o.last_error_safe AS error, o.attempts,
           o.created_at, o.processed_at, o.notification_id, o.recipient_user_id, o.delivery
    FROM public.notification_outbox o
    WHERE p_channel IS NULL OR p_channel = 'push'
    UNION ALL
    SELECT e.id, 'email', e.status, e.last_error_safe, e.attempts,
           e.created_at, e.processed_at, e.notification_id, e.recipient_user_id, '{}'::jsonb
    FROM public.notification_email_outbox e
    WHERE p_channel IS NULL OR p_channel = 'email'
    UNION ALL
    SELECT n.id, 'in_app', CASE WHEN n.read_at IS NULL THEN 'unread' ELSE 'read' END, NULL, 0,
           n.created_at, n.read_at, n.id, n.user_id, '{}'::jsonb
    FROM public.notifications n
    WHERE p_channel IS NULL OR p_channel = 'in_app'
  ),
  filtered AS (
    SELECT en.*, n.type, n.category, COALESCE(n.title_ar, n.title) AS title_ar,
           COALESCE(n.title_en, n.title) AS title_en, n.booking_id,
           pr.full_name AS recipient_name, pr.phone AS recipient_phone
    FROM entries en
    JOIN public.notifications n ON n.id = en.notification_id
    LEFT JOIN public.profiles pr ON pr.id = en.recipient_user_id
    WHERE (p_since IS NULL OR en.created_at >= p_since)
      AND (
        p_status IS NULL
        OR (p_status = 'failures' AND en.status IN ('failed', 'dead'))
        OR en.status = p_status
      )
      AND (
        v_search = ''
        OR strpos(lower(COALESCE(pr.full_name, '')), lower(v_search)) > 0
        OR strpos(lower(n.type), lower(v_search)) > 0
        OR (
          v_digits <> ''
          AND (
            strpos(regexp_replace(COALESCE(pr.phone, ''), '\D', '', 'g'), v_digits) > 0
            OR strpos(
              CASE
                WHEN regexp_replace(COALESCE(pr.phone, ''), '\D', '', 'g') LIKE '0%'
                  THEN '20' || substr(regexp_replace(pr.phone, '\D', '', 'g'), 2)
                ELSE regexp_replace(COALESCE(pr.phone, ''), '\D', '', 'g')
              END,
              v_norm
            ) > 0
          )
        )
      )
  ),
  page AS (
    SELECT * FROM filtered
    ORDER BY created_at DESC, id
    LIMIT v_limit OFFSET v_offset
  )
  SELECT
    (SELECT count(*) FROM filtered),
    COALESCE(jsonb_agg(jsonb_build_object(
      'id', p.id,
      'channel', p.channel,
      'status', p.status,
      'error', p.error,
      'attempts', p.attempts,
      'created_at', p.created_at,
      'processed_at', p.processed_at,
      'notification_id', p.notification_id,
      'type', p.type,
      'category', p.category,
      'title_ar', p.title_ar,
      'title_en', p.title_en,
      'booking_id', p.booking_id,
      'recipient_id', p.recipient_user_id,
      'recipient_name', p.recipient_name,
      'recipient_phone', p.recipient_phone,
      'delivery', p.delivery
    ) ORDER BY p.created_at DESC, p.id), '[]'::jsonb)
  INTO v_total, v_rows
  FROM page p;

  RETURN jsonb_build_object('total', COALESCE(v_total, 0), 'limit', v_limit, 'offset', v_offset, 'rows', v_rows);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_notification_log(text, text, text, timestamptz, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_notification_log(text, text, text, timestamptz, int, int) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_notification_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since timestamptz := now() - interval '7 days';
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'devices', jsonb_build_object(
      'android', (SELECT count(*) FROM public.device_push_tokens WHERE revoked_at IS NULL AND platform = 'android'),
      'ios', (SELECT count(*) FROM public.device_push_tokens WHERE revoked_at IS NULL AND platform = 'ios'),
      'web', (SELECT count(*) FROM public.push_subscriptions WHERE revoked_at IS NULL),
      'users_reachable', (
        SELECT count(DISTINCT x.user_id) FROM (
          SELECT user_id FROM public.device_push_tokens WHERE revoked_at IS NULL
          UNION SELECT user_id FROM public.push_subscriptions WHERE revoked_at IS NULL
        ) x
      ),
      'users_total', (SELECT count(DISTINCT user_id) FROM public.user_roles WHERE role IN ('customer', 'provider'))
    ),
    'push_7d', (
      SELECT COALESCE(jsonb_object_agg(s.status, s.c), '{}'::jsonb)
      FROM (SELECT status, count(*) c FROM public.notification_outbox WHERE created_at >= v_since GROUP BY status) s
    ),
    'email_7d', (
      SELECT COALESCE(jsonb_object_agg(s.status, s.c), '{}'::jsonb)
      FROM (SELECT status, count(*) c FROM public.notification_email_outbox WHERE created_at >= v_since GROUP BY status) s
    ),
    'in_app_7d', (SELECT count(*) FROM public.notifications WHERE created_at >= v_since),
    'failures_7d', (
      (SELECT count(*) FROM public.notification_outbox WHERE status IN ('failed', 'dead') AND created_at >= v_since)
      + (SELECT count(*) FROM public.notification_email_outbox WHERE status IN ('failed', 'dead') AND created_at >= v_since)
    ),
    'email_status', COALESCE((SELECT s.value FROM public.settings s WHERE s.key = 'email_delivery_status'), '{}'::jsonb),
    'push_last_processed_at', (SELECT max(processed_at) FROM public.notification_outbox),
    'email_last_processed_at', (SELECT max(processed_at) FROM public.notification_email_outbox WHERE status = 'sent')
  ) INTO v_result;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_notification_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_notification_overview() TO authenticated;

-- Sends a test notification to the calling admin through the real pipeline
-- (in-app row -> push outbox -> email outbox). Limited to 5 per 10 minutes.
CREATE OR REPLACE FUNCTION public.admin_send_test_notification()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  IF (
    SELECT count(*) FROM public.notifications
    WHERE user_id = v_uid AND type = 'admin_test' AND created_at >= now() - interval '10 minutes'
  ) >= 5 THEN
    RAISE EXCEPTION 'TEST_NOTIFICATION_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.notifications (
    user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
  )
  VALUES (
    v_uid, 'admin_test', 'system',
    'Famy test notification', 'If you can read this, notifications reach you.',
    'Famy test notification', 'إشعار تجربة من فامي',
    'If you can read this, notifications reach you.', 'لو وصلك الإشعار ده يبقى الإشعارات شغالة عندك.',
    jsonb_build_object('test', true), '/admin/notifications'
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_send_test_notification() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_send_test_notification() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_retry_email_notification(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.notification_email_outbox
  SET status = CASE
        WHEN public.famy_user_delivery_email(recipient_user_id) IS NULL THEN 'no_email'
        ELSE 'queued'
      END,
      attempts = 0,
      next_attempt_at = now(),
      last_error_safe = NULL,
      processed_at = NULL
  WHERE id = p_id
    AND status IN ('failed', 'dead', 'not_configured', 'no_email');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a failed or unsent email can be retried.' USING ERRCODE = '23514';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_retry_email_notification(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_retry_email_notification(uuid) TO authenticated;

-- Push retry now also accepts no_device, so an admin can resend after the
-- recipient turns notifications on. Same admin gate as before.
CREATE OR REPLACE FUNCTION public.admin_retry_notification(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.notification_outbox
  SET status = 'queued', next_attempt_at = now(), attempts = 0, processing_started_at = NULL,
      last_error_safe = NULL, processed_at = NULL
  WHERE id = p_id AND status IN ('failed', 'dead', 'no_device');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification is not in a retryable state.' USING ERRCODE = '23514';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_retry_notification(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_retry_notification(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Campaign audience segments
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_campaigns
  DROP CONSTRAINT IF EXISTS notification_campaigns_target_check;
ALTER TABLE public.notification_campaigns
  ADD CONSTRAINT notification_campaigns_target_check
  CHECK (target IN (
    'customers', 'providers', 'all',
    'customers_online', 'customers_in_person',
    'providers_tutoring', 'providers_babysitting'
  ));

-- One audience definition shared by the preview count and the send, so the
-- number the admin confirms is the number that receives it. Admin accounts
-- are never in an audience.
CREATE OR REPLACE FUNCTION public.famy_campaign_audience(p_target text)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT a.user_id
  FROM (
    SELECT ur.user_id
    FROM public.user_roles ur
    WHERE p_target IN ('customers', 'all') AND ur.role = 'customer'
    UNION
    SELECT ur.user_id
    FROM public.user_roles ur
    WHERE p_target IN ('providers', 'all') AND ur.role = 'provider'
    UNION
    SELECT b.customer_id
    FROM public.bookings b
    WHERE p_target = 'customers_online' AND b.service_mode = 'online'
    UNION
    SELECT b.customer_id
    FROM public.bookings b
    WHERE p_target = 'customers_in_person' AND b.service_mode IS DISTINCT FROM 'online'
    UNION
    SELECT p.profile_id
    FROM public.providers p
    JOIN public.provider_services ps ON ps.provider_id = p.id
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    WHERE p_target = 'providers_tutoring' AND c.slug IN ('tutoring', 'quran', 'music')
    UNION
    SELECT p.profile_id
    FROM public.providers p
    JOIN public.provider_services ps ON ps.provider_id = p.id
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    WHERE p_target = 'providers_babysitting' AND c.slug = 'babysitting'
  ) a
  WHERE a.user_id IS NOT NULL
    AND NOT public.has_role(a.user_id, 'admin');
$$;
REVOKE ALL ON FUNCTION public.famy_campaign_audience(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_campaign_audience(text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_preview_campaign_audience(p_target text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin role required.' USING ERRCODE = '42501';
  END IF;
  IF p_target NOT IN (
    'customers', 'providers', 'all',
    'customers_online', 'customers_in_person',
    'providers_tutoring', 'providers_babysitting'
  ) THEN
    RAISE EXCEPTION 'Invalid target.' USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO v_count FROM public.famy_campaign_audience(p_target);
  RETURN COALESCE(v_count, 0);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_preview_campaign_audience(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_preview_campaign_audience(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.expand_campaign_recipients(p_campaign_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_c RECORD;
  v_count integer;
BEGIN
  SELECT * INTO v_c FROM public.notification_campaigns WHERE id = p_campaign_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, campaign_id)
  SELECT a.uid, 'campaign', 'campaign',
    v_c.title_en, v_c.body_en, v_c.title_en, v_c.title_ar, v_c.body_en, v_c.body_ar,
    jsonb_build_object('campaign_id', v_c.id), v_c.id
  FROM public.famy_campaign_audience(v_c.target) AS a(uid)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.notifications n WHERE n.campaign_id = v_c.id AND n.user_id = a.uid
  );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.expand_campaign_recipients(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. «مشاكل»: failed notifications now include email failures
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_monitoring_summary(
  p_since timestamptz DEFAULT (now() - interval '7 days')
)
RETURNS TABLE (
  recent_errors bigint,
  failed_payments bigint,
  failed_notifications bigint,
  oldest_error_at timestamptz,
  oldest_failed_payment_at timestamptz,
  oldest_failed_notification_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    (SELECT count(*) FROM public.error_logs WHERE created_at >= p_since),
    (SELECT count(*) FROM public.payments WHERE status IN ('failed', 'rejected') AND created_at >= p_since),
    (SELECT count(*) FROM public.notification_outbox WHERE status IN ('failed', 'dead') AND created_at >= p_since)
      + (SELECT count(*) FROM public.notification_email_outbox WHERE status IN ('failed', 'dead') AND created_at >= p_since),
    (SELECT min(created_at) FROM public.error_logs WHERE created_at >= p_since),
    (SELECT min(created_at) FROM public.payments WHERE status IN ('failed', 'rejected') AND created_at >= p_since),
    (SELECT min(x.created_at) FROM (
      SELECT created_at FROM public.notification_outbox WHERE status IN ('failed', 'dead') AND created_at >= p_since
      UNION ALL
      SELECT created_at FROM public.notification_email_outbox WHERE status IN ('failed', 'dead') AND created_at >= p_since
    ) x);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_monitoring_summary(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_monitoring_summary(timestamptz) TO authenticated;

NOTIFY pgrst, 'reload schema';
