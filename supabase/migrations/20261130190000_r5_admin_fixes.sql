-- R5 admin audit fixes (#694 #695 #696 #697 #699 #705).
-- Every function below is re-derived from its live Production definition; only the
-- lines named in each section change. Re-runnable.

-- ---------------------------------------------------------------------------
-- #694 Settings changes are audited, and settings keys can't be deleted from the API.
-- ---------------------------------------------------------------------------

-- `settings` has a text primary key (`key`), so the generic tg_audit_changes (which
-- reads NEW.id) can't be used. This mirrors it: same actor, role, reason and
-- correlation logic, with the key kept in old/new values and entity_id left NULL.
CREATE OR REPLACE FUNCTION public.tg_audit_settings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_key text := COALESCE(NEW.key, OLD.key);
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_reason text;
  v_correlation_id uuid;
  v_old jsonb;
  v_new jsonb;
  v_deny_keys CONSTANT text[] := ARRAY[
    'password', 'password_hash', 'access_token', 'refresh_token', 'service_role_key',
    'api_key', 'secret', 'secret_key', 'private_key', 'token', 'client_secret',
    'authorization', 'auth_token', 'session_token'
  ];
BEGIN
  -- Machine-written status (the email worker refreshes it on every run).
  IF v_key = 'email_delivery_status' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.key = OLD.key AND NEW.value IS NOT DISTINCT FROM OLD.value THEN
    RETURN NEW;
  END IF;

  IF TG_OP <> 'INSERT' THEN
    v_old := jsonb_build_object('key', OLD.key, 'value', public.audit_redact_jsonb(OLD.value, v_deny_keys));
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_new := jsonb_build_object('key', NEW.key, 'value', public.audit_redact_jsonb(NEW.value, v_deny_keys));
  END IF;

  IF public.has_role(v_actor, 'admin') THEN v_actor_role := 'admin';
  ELSIF public.has_role(v_actor, 'provider') THEN v_actor_role := 'provider';
  ELSIF public.has_role(v_actor, 'customer') THEN v_actor_role := 'customer';
  ELSE v_actor_role := NULL;
  END IF;

  v_reason := NULLIF(btrim(current_setting('app.audit_reason', true)), '');

  BEGIN
    v_correlation_id := NULLIF(current_setting('app.audit_correlation_id', true), '')::uuid;
  EXCEPTION WHEN others THEN
    v_correlation_id := NULL;
  END;
  IF v_correlation_id IS NULL THEN
    v_correlation_id := gen_random_uuid();
    PERFORM set_config('app.audit_correlation_id', v_correlation_id::text, true);
  END IF;

  INSERT INTO public.audit_logs(
    actor_id, actor_role, action, entity, entity_id, booking_id, reason, correlation_id,
    old_values, new_values, diff
  )
  VALUES (
    v_actor, v_actor_role, TG_OP, 'settings', NULL, NULL, v_reason, v_correlation_id,
    v_old, v_new,
    CASE WHEN TG_OP = 'UPDATE' THEN v_new ELSE NULL END
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.tg_audit_settings() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_settings ON public.settings;
CREATE TRIGGER trg_audit_settings
  AFTER INSERT OR UPDATE OR DELETE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_settings();

-- Admins insert and update settings (the screens upsert); nobody deletes a key from the API.
DROP POLICY IF EXISTS settings_admin_write ON public.settings;
DROP POLICY IF EXISTS settings_admin_insert ON public.settings;
DROP POLICY IF EXISTS settings_admin_update ON public.settings;
CREATE POLICY settings_admin_insert ON public.settings
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'::public.app_role));
CREATE POLICY settings_admin_update ON public.settings
  FOR UPDATE TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'::public.app_role));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.settings FROM anon;
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.settings FROM authenticated;
-- The admin screens upsert settings; RLS above limits these to admins. (Production
-- already had them through default privileges; this makes them explicit.)
GRANT SELECT, INSERT, UPDATE ON public.settings TO authenticated;

-- ---------------------------------------------------------------------------
-- #705 Teaching subjects, levels and curricula are audited like categories.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_audit_teaching_subjects ON public.teaching_subjects;
CREATE TRIGGER trg_audit_teaching_subjects
  AFTER INSERT OR UPDATE OR DELETE ON public.teaching_subjects
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_changes();

DROP TRIGGER IF EXISTS trg_audit_teaching_levels ON public.teaching_levels;
CREATE TRIGGER trg_audit_teaching_levels
  AFTER INSERT OR UPDATE OR DELETE ON public.teaching_levels
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_changes();

DROP TRIGGER IF EXISTS trg_audit_teaching_curricula ON public.teaching_curricula;
CREATE TRIGGER trg_audit_teaching_curricula
  AFTER INSERT OR UPDATE OR DELETE ON public.teaching_curricula
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_changes();

-- ---------------------------------------------------------------------------
-- #695 Approved providers can't delete the KYC files their approval was based on.
-- ---------------------------------------------------------------------------

-- Definer so the certificate lookup isn't hidden by the caller's RLS.
-- Rules (same as the table rows):
--   * own folder only;
--   * a file behind a verified certificate is never deletable by the provider;
--   * otherwise deletable while onboarding is editable, or (credentials) while the
--     certificate using it is still pending or rejected.
-- Admins never delete these files from the API; account deletion runs with the
-- service role and is not affected.
CREATE OR REPLACE FUNCTION public.provider_storage_file_deletable(p_bucket text, p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.providers p
    WHERE p.profile_id = auth.uid()
      AND p.id::text = (storage.foldername(p_name))[1]
      AND NOT EXISTS (
        SELECT 1 FROM public.provider_certificates c
        WHERE c.provider_id = p.id AND c.file_path = p_name AND c.status = 'verified'
      )
      AND (
        public.provider_onboarding_editable(p.onboarding_status)
        OR (
          p_bucket = 'provider-credentials'
          AND EXISTS (
            SELECT 1 FROM public.provider_certificates c
            WHERE c.provider_id = p.id AND c.file_path = p_name AND c.status <> 'verified'
          )
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION public.provider_storage_file_deletable(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_storage_file_deletable(text, text) TO authenticated;

DROP POLICY IF EXISTS "Providers can delete own documents" ON storage.objects;
CREATE POLICY "Providers can delete own documents" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'provider-documents'
    AND public.provider_storage_file_deletable('provider-documents', name)
  );

DROP POLICY IF EXISTS provider_credentials_owner_delete ON storage.objects;
CREATE POLICY provider_credentials_owner_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'provider-credentials'
    AND public.provider_storage_file_deletable('provider-credentials', name)
  );

-- ---------------------------------------------------------------------------
-- #696 Payout, debt payment and ledger adjustment are safe to retry.
-- ---------------------------------------------------------------------------
ALTER TABLE public.provider_ledger_entries
  ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE UNIQUE INDEX IF NOT EXISTS provider_ledger_idempotency_key_uidx
  ON public.provider_ledger_entries (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Re-derived from 20261127020000_round1_fixes.sql; the idempotency lines are new.
CREATE OR REPLACE FUNCTION public.tg_provider_ledger_set_reference()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_ref text := NULLIF(btrim(current_setting('app.ledger_reference', true)), '');
  v_key text := NULLIF(btrim(current_setting('app.ledger_idempotency_key', true)), '');
BEGIN
  IF NEW.reference IS NULL AND v_ref IS NOT NULL
     AND NEW.kind IN ('payout_sent', 'debt_payment_received') THEN
    NEW.reference := v_ref;
  END IF;
  IF NEW.idempotency_key IS NULL AND v_key IS NOT NULL
     AND NEW.kind IN ('payout_sent', 'debt_payment_received', 'adjustment') THEN
    NEW.idempotency_key := v_key;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_provider_ledger_set_reference() FROM PUBLIC, anon, authenticated;

-- Shared replay check: returns the entry already recorded for this key, or NULL.
CREATE OR REPLACE FUNCTION public.ledger_idempotent_replay(
  p_key text,
  p_provider_id uuid,
  p_kind text,
  p_direction text,
  p_amount numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_existing public.provider_ledger_entries%ROWTYPE;
BEGIN
  IF p_key IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_existing FROM public.provider_ledger_entries e WHERE e.idempotency_key = p_key;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_existing.provider_id <> p_provider_id OR v_existing.kind <> p_kind
     OR v_existing.direction <> p_direction OR v_existing.amount <> p_amount THEN
    RAISE EXCEPTION 'LEDGER_IDEMPOTENCY_CONFLICT: This key was already used for a different money record.'
      USING ERRCODE = '23505';
  END IF;
  RETURN v_existing.id;
END;
$$;
REVOKE ALL ON FUNCTION public.ledger_idempotent_replay(text, uuid, text, text, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ledger_idempotency_scope(
  p_kind text,
  p_provider_id uuid,
  p_key text
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
DECLARE
  v_raw text := NULLIF(btrim(COALESCE(p_key, '')), '');
BEGIN
  IF v_raw IS NULL THEN
    RETURN NULL;
  END IF;
  IF length(v_raw) > 200 THEN
    RAISE EXCEPTION 'LEDGER_IDEMPOTENCY_KEY_INVALID' USING ERRCODE = '22023';
  END IF;
  RETURN 'admin_ledger:' || p_kind || ':' || p_provider_id::text || ':' || v_raw;
END;
$$;
REVOKE ALL ON FUNCTION public.ledger_idempotency_scope(text, uuid, text) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.admin_record_provider_payout(uuid, numeric, text, text, text);
CREATE OR REPLACE FUNCTION public.admin_record_provider_payout(
  p_provider_id uuid,
  p_amount numeric,
  p_reference text,
  p_reason text,
  p_note text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_net numeric;
  v_id uuid;
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_reference IS NULL OR btrim(p_reference) = ''
     OR p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Amount, reference and reason are required' USING ERRCODE = '23514';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('famy_provider_wallet:' || p_provider_id::text, 0));

  -- A retry of the same request returns the first record (checked before the cap,
  -- which the first record already lowered).
  v_key := public.ledger_idempotency_scope('payout_sent', p_provider_id, p_idempotency_key);
  v_id := public.ledger_idempotent_replay(v_key, p_provider_id, 'payout_sent', 'debit', p_amount);
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  SELECT COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE -e.amount END), 0)
    INTO v_net
  FROM public.provider_ledger_entries e
  WHERE e.provider_id = p_provider_id;

  IF p_amount > GREATEST(v_net, 0) THEN
    RAISE EXCEPTION 'Payout exceeds payable balance after lesson-report holds' USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.audit_reason', btrim(p_reason), true);
  PERFORM set_config('app.ledger_reference', btrim(p_reference), true);
  PERFORM set_config('app.ledger_idempotency_key', COALESCE(v_key, ''), true);
  v_id := public.ledger_insert_entry(
    p_provider_id, NULL, 'payout_sent', 'debit', p_amount,
    'manual_transfer', concat('ref:', btrim(p_reference), ' ', coalesce(btrim(p_note), '')), auth.uid(), NULL
  );
  PERFORM set_config('app.ledger_reference', '', true);
  PERFORM set_config('app.ledger_idempotency_key', '', true);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_record_provider_payout(uuid, numeric, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_provider_payout(uuid, numeric, text, text, text, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.admin_record_provider_debt_payment(uuid, numeric, text, text, text);
CREATE OR REPLACE FUNCTION public.admin_record_provider_debt_payment(
  p_provider_id uuid,
  p_amount numeric,
  p_reference text,
  p_reason text,
  p_note text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_net numeric;
  v_id uuid;
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_reference IS NULL OR btrim(p_reference) = ''
     OR p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Amount, reference and reason are required' USING ERRCODE = '23514';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('famy_provider_wallet:' || p_provider_id::text, 0));

  v_key := public.ledger_idempotency_scope('debt_payment_received', p_provider_id, p_idempotency_key);
  v_id := public.ledger_idempotent_replay(v_key, p_provider_id, 'debt_payment_received', 'credit', p_amount);
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  SELECT COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE -e.amount END), 0)
    INTO v_net
  FROM public.provider_ledger_entries e
  WHERE e.provider_id = p_provider_id;

  IF p_amount > -v_net THEN
    RAISE EXCEPTION 'Payment is more than this provider owes Famy' USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.audit_reason', btrim(p_reason), true);
  PERFORM set_config('app.ledger_reference', btrim(p_reference), true);
  PERFORM set_config('app.ledger_idempotency_key', COALESCE(v_key, ''), true);
  v_id := public.ledger_insert_entry(
    p_provider_id, NULL, 'debt_payment_received', 'credit', p_amount,
    'manual_transfer', concat('ref:', btrim(p_reference), ' ', coalesce(btrim(p_note), '')), auth.uid(), NULL
  );
  PERFORM set_config('app.ledger_reference', '', true);
  PERFORM set_config('app.ledger_idempotency_key', '', true);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_record_provider_debt_payment(uuid, numeric, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_provider_debt_payment(uuid, numeric, text, text, text, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.admin_provider_ledger_adjustment(uuid, text, numeric, text, text);
CREATE OR REPLACE FUNCTION public.admin_provider_ledger_adjustment(
  p_provider_id uuid,
  p_direction text,
  p_amount numeric,
  p_reason text,
  p_note text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid;
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Reason is required' USING ERRCODE = '23514';
  END IF;

  -- Same wallet lock as payouts and debt payments.
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_provider_wallet:' || p_provider_id::text, 0));

  v_key := public.ledger_idempotency_scope('adjustment', p_provider_id, p_idempotency_key);
  v_id := public.ledger_idempotent_replay(v_key, p_provider_id, 'adjustment', p_direction, p_amount);
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  PERFORM set_config('app.audit_reason', btrim(p_reason), true);
  PERFORM set_config('app.ledger_idempotency_key', COALESCE(v_key, ''), true);
  v_id := public.ledger_insert_entry(
    p_provider_id, NULL, 'adjustment', p_direction, p_amount, NULL, btrim(p_note), auth.uid(), NULL
  );
  PERFORM set_config('app.ledger_idempotency_key', '', true);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_provider_ledger_adjustment(uuid, text, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_provider_ledger_adjustment(uuid, text, numeric, text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- #697 Hygiene.
-- ---------------------------------------------------------------------------

-- Ledger, settlement and audit tables are written only by SECURITY DEFINER functions.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES
  ON public.audit_logs, public.provider_ledger_entries,
     public.provider_settlements, public.provider_settlement_accounts
  FROM anon, authenticated;
REVOKE SELECT ON public.audit_logs FROM anon;

-- Legacy wallet RPC: same checks as admin_wallet_adjust (target is a customer, the
-- booking is theirs). Re-derived from the live definition; the two checks are new.
CREATE OR REPLACE FUNCTION public.admin_adjust_customer_wallet(
  p_customer_id uuid,
  p_direction text,
  p_amount numeric,
  p_reason_note text,
  p_booking_id uuid DEFAULT NULL::uuid,
  p_idempotency_key text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_balance numeric;
  v_reason text;
  v_entry_id uuid;
  v_key text;
  v_existing public.customer_wallet_entries%ROWTYPE;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF p_reason_note IS NULL OR btrim(p_reason_note) = '' THEN
    RAISE EXCEPTION 'A reason is required.' USING ERRCODE = '23514';
  END IF;
  IF p_direction NOT IN ('credit', 'debit') THEN
    RAISE EXCEPTION 'Invalid wallet direction.' USING ERRCODE = '23514';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Wallet amount must be positive.' USING ERRCODE = '23514';
  END IF;
  IF NULLIF(btrim(COALESCE(p_idempotency_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'WALLET_IDEMPOTENCY_KEY_REQUIRED: An idempotency key is required for wallet adjustments.'
      USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p_customer_id AND ur.role = 'customer'
  ) THEN
    RAISE EXCEPTION 'Customer not found.' USING ERRCODE = 'P0002';
  END IF;
  IF p_booking_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.bookings b WHERE b.id = p_booking_id AND b.customer_id = p_customer_id
  ) THEN
    RAISE EXCEPTION 'WALLET_BOOKING_MISMATCH: This booking is not the customer''s.' USING ERRCODE = '23514';
  END IF;

  PERFORM public.lock_customer_debts(p_customer_id);
  PERFORM public.lock_customer_wallet(p_customer_id);

  v_key := 'admin_wallet:' || p_customer_id::text || ':' || btrim(p_idempotency_key);

  SELECT * INTO v_existing
  FROM public.customer_wallet_entries e
  WHERE e.idempotency_key = v_key;
  IF FOUND THEN
    IF v_existing.direction <> p_direction
       OR v_existing.amount <> p_amount
       OR v_existing.customer_id <> p_customer_id THEN
      RAISE EXCEPTION 'WALLET_IDEMPOTENCY_CONFLICT: This key was already used for a different wallet adjustment.'
        USING ERRCODE = '23505';
    END IF;
    RETURN v_existing.id;
  END IF;

  SELECT COALESCE(
    sum(CASE WHEN e.direction = 'credit' THEN e.amount ELSE -e.amount END),
    0
  ) INTO v_balance
  FROM public.customer_wallet_entries e
  WHERE e.customer_id = p_customer_id;

  IF p_direction = 'debit' AND v_balance < p_amount THEN
    RAISE EXCEPTION 'Wallet balance is insufficient for this debit.' USING ERRCODE = '23514';
  END IF;

  v_reason := CASE WHEN p_direction = 'credit' THEN 'admin_credit' ELSE 'admin_debit' END;

  v_entry_id := public.customer_wallet_insert_entry(
    p_customer_id,
    p_direction,
    p_amount,
    v_reason,
    p_booking_id,
    NULL,
    v_admin,
    v_key,
    jsonb_build_object('admin_reason', btrim(p_reason_note))
  );

  RETURN v_entry_id;
END;
$$;

-- Pure text helpers, only called from SECURITY DEFINER functions.
REVOKE ALL ON FUNCTION public.admin_section_review_notification_copy(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_wallet_category_label(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- #699 The admin can send the test email to an address they type, and see each
-- channel's result.
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_email_outbox
  ADD COLUMN IF NOT EXISTS override_email text;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'notification_email_outbox_override_email_check'
      AND conrelid = 'public.notification_email_outbox'::regclass
  ) THEN
    ALTER TABLE public.notification_email_outbox
      ADD CONSTRAINT notification_email_outbox_override_email_check
      CHECK (
        override_email IS NULL
        OR (length(override_email) <= 254 AND override_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
      );
  END IF;
END $$;

-- Re-derived from 20261128161700_push_email_honest_delivery.sql; only the recipient
-- address line changes (a test address wins over the account address).
CREATE OR REPLACE FUNCTION public.claim_notification_email_batch(
  p_batch_size integer DEFAULT 25,
  p_stale_minutes integer DEFAULT 5
)
RETURNS TABLE(
  id uuid, notification_id uuid, recipient_user_id uuid, attempts integer, to_email text,
  recipient_name text, locale text, type text, title_ar text, title_en text, body_ar text,
  body_en text, deep_link text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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
    RETURNING o.id, o.notification_id, o.recipient_user_id, o.attempts, o.override_email
  )
  SELECT
    c.id,
    c.notification_id,
    c.recipient_user_id,
    c.attempts,
    COALESCE(c.override_email, public.famy_user_delivery_email(c.recipient_user_id)),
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
REVOKE ALL ON FUNCTION public.claim_notification_email_batch(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_email_batch(integer, integer) TO service_role;

-- Re-derived from the live definition; the address check now counts a test address.
CREATE OR REPLACE FUNCTION public.admin_retry_email_notification(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.notification_email_outbox
  SET status = CASE
        WHEN COALESCE(override_email, public.famy_user_delivery_email(recipient_user_id)) IS NULL THEN 'no_email'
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

-- Re-derived from the live definition: takes an optional test address, and the
-- Arabic body has no trailing period.
DROP FUNCTION IF EXISTS public.admin_send_test_notification();
CREATE OR REPLACE FUNCTION public.admin_send_test_notification(p_email text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_email text := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  IF v_email IS NOT NULL
     AND (length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') THEN
    RAISE EXCEPTION 'TEST_NOTIFICATION_EMAIL_INVALID' USING ERRCODE = '22023';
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
    'If you can read this, notifications reach you.', 'لو وصلك الإشعار ده يبقى الإشعارات شغالة عندك',
    jsonb_build_object('test', true), '/admin/notifications'
  )
  RETURNING id INTO v_id;

  -- The test email goes to the typed address only (never stored on the account).
  IF v_email IS NOT NULL THEN
    INSERT INTO public.notification_email_outbox (
      notification_id, recipient_user_id, status, override_email, next_attempt_at, processed_at
    )
    VALUES (v_id, v_uid, 'queued', v_email, now(), NULL)
    ON CONFLICT (notification_id) DO UPDATE
      SET override_email = EXCLUDED.override_email,
          status = 'queued',
          attempts = 0,
          next_attempt_at = now(),
          last_error_safe = NULL,
          processed_at = NULL;
  END IF;

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_send_test_notification(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_send_test_notification(text) TO authenticated, service_role;

-- What happened to one of the admin's own test notifications, per channel.
CREATE OR REPLACE FUNCTION public.admin_test_notification_result(p_notification_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_push jsonb;
  v_email jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.id = p_notification_id AND n.user_id = v_uid AND n.type = 'admin_test'
  ) THEN
    RAISE EXCEPTION 'Test notification not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT jsonb_build_object('status', o.status, 'error', o.last_error_safe)
    INTO v_push
  FROM public.notification_outbox o
  WHERE o.notification_id = p_notification_id
  ORDER BY o.created_at DESC
  LIMIT 1;

  SELECT jsonb_build_object('status', e.status, 'error', e.last_error_safe)
    INTO v_email
  FROM public.notification_email_outbox e
  WHERE e.notification_id = p_notification_id;

  RETURN jsonb_build_object('push', v_push, 'email', v_email);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_test_notification_result(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_test_notification_result(uuid) TO authenticated, service_role;
