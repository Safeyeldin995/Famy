-- Notification copy fixes:
--  1. tg_reschedule_notify: bilingual copy, category, booking_id and deep link
--     (no raw response_reason in the body).
--  2. process_due_reminders: Arabic service name, lead-time wording, and email
--     only for the largest reminder (>= 24h or the largest active lead).
--  3. famy_invoke_send_push_notifications: HTTP timeout like the other workers.
-- All three are CREATE OR REPLACE with the live signature, SECURITY DEFINER,
-- search_path, owner and grants unchanged, so the migration is idempotent.

-- ---------------------------------------------------------------------------
-- 1. Reschedule notifications
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_reschedule_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_booking RECORD;
  v_provider_user uuid;
  v_recipient uuid;
  v_type text;
  v_title_en text;
  v_title_ar text;
  v_body_en text;
  v_body_ar text;
  v_link text;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = NEW.booking_id;
  SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_booking.provider_id;

  IF TG_OP = 'INSERT' THEN
    -- Notify whichever party did not make this proposal.
    IF NEW.requested_by = v_booking.customer_id THEN
      v_recipient := v_provider_user;
    ELSE
      v_recipient := v_booking.customer_id;
    END IF;
    v_type := 'reschedule_requested';
    v_title_en := 'Reschedule requested';
    v_title_ar := 'طلب تغيير موعد';
    v_body_en := 'The other party proposed a new time for your booking.';
    v_body_ar := 'طلب الطرف الآخر موعدا جديدا لحجزك';

  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'accepted' THEN
      v_recipient := NEW.requested_by;
      v_type := 'reschedule_accepted';
      v_title_en := 'New time accepted';
      v_title_ar := 'تم قبول الموعد الجديد';
      v_body_en := 'Your proposed time was accepted. The booking has been updated.';
      v_body_ar := 'تم تحديث موعد حجزك';
    ELSIF NEW.status = 'rejected' THEN
      v_recipient := NEW.requested_by;
      v_type := 'reschedule_rejected';
      v_title_en := 'New time declined';
      v_title_ar := 'تم رفض الموعد الجديد';
      v_body_en := 'Your proposed time was declined. The booking time has not changed.';
      v_body_ar := 'بقي موعد حجزك كما هو';
    ELSIF NEW.status = 'cancelled' THEN
      -- Requester cancelled their own pending request: notify the other party.
      IF NEW.requested_by = v_booking.customer_id THEN
        v_recipient := v_provider_user;
      ELSE
        v_recipient := v_booking.customer_id;
      END IF;
      v_type := 'reschedule_cancelled';
      v_title_en := 'Reschedule request cancelled';
      v_title_ar := 'تم إلغاء طلب تغيير الموعد';
      v_body_en := 'The reschedule request was withdrawn. The booking time has not changed.';
      v_body_ar := 'بقي موعد حجزك كما هو';
    END IF;
  END IF;

  IF v_recipient IS NOT NULL AND v_type IS NOT NULL THEN
    IF v_recipient = v_booking.customer_id THEN
      v_link := '/booking/' || NEW.booking_id;
    ELSE
      v_link := '/pro/booking/' || NEW.booking_id;
    END IF;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    )
    VALUES (
      v_recipient, v_type, 'booking', v_title_en, v_body_en,
      v_title_en, v_title_ar, v_body_en, v_body_ar,
      jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
      v_link, NEW.booking_id
    );
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Booking reminders
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_due_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_row RECORD;
  v_count integer := 0;
  v_booking public.bookings%ROWTYPE;
  v_rule public.booking_reminder_rules%ROWTYPE;
  v_service_name_en text;
  v_service_name_ar text;
  v_link text;
  v_type text;
  v_title_en text;
  v_title_ar text;
  v_body_en text;
  v_body_ar text;
  v_online boolean;
  v_lead integer;
  v_max_lead integer;
  v_when_en text;
  v_when_ar text;
BEGIN
  SELECT max(lead_minutes) INTO v_max_lead
  FROM public.booking_reminder_rules WHERE is_active;

  FOR v_row IN
    SELECT * FROM public.booking_reminders
    WHERE status = 'pending' AND scheduled_for <= now()
    ORDER BY scheduled_for
    FOR UPDATE SKIP LOCKED
  LOOP
    SELECT * INTO v_booking FROM public.bookings WHERE id = v_row.booking_id;

    IF NOT FOUND OR v_booking.status <> 'confirmed' OR v_booking.start_at <= now() THEN
      UPDATE public.booking_reminders SET status = 'cancelled' WHERE id = v_row.id;
      CONTINUE;
    END IF;

    SELECT * INTO v_rule FROM public.booking_reminder_rules WHERE id = v_row.rule_id;
    SELECT name_en, name_ar INTO v_service_name_en, v_service_name_ar
    FROM public.services WHERE id = v_booking.service_id;
    v_service_name_ar := COALESCE(NULLIF(btrim(v_service_name_ar), ''), NULLIF(btrim(v_service_name_en), ''));
    v_service_name_en := NULLIF(btrim(v_service_name_en), '');
    v_online := COALESCE(v_booking.service_mode, 'in_person') = 'online';
    v_lead := COALESCE(v_rule.lead_minutes, 0);

    IF v_online THEN
      v_link := '/online/lessons/' || v_booking.id || '/room';
    ELSIF v_row.recipient_user_id = v_booking.customer_id THEN
      v_link := '/booking/' || v_booking.id;
    ELSE
      v_link := '/pro/booking/' || v_booking.id;
    END IF;

    IF v_online AND v_lead = 10 THEN
      v_type := 'online_lesson_starting';
      v_title_en := 'Your online lesson starts soon';
      v_title_ar := 'تبدأ الحصة الأونلاين قريبا';
      v_body_en := 'Your session starts in about 10 minutes. Tap to join when you are ready.';
      v_body_ar := 'تبدأ الحصة الأونلاين بعد نحو 10 دقائق، اضغط للدخول';
    ELSE
      -- Only the earliest (largest) reminder is also emailed; shorter ones
      -- use a push and in-app only type.
      IF v_lead >= 1440 OR v_lead = COALESCE(v_max_lead, v_lead) THEN
        v_type := 'booking_reminder';
      ELSE
        v_type := 'booking_reminder_soon';
      END IF;

      IF v_lead >= 1440 THEN
        v_when_en := 'tomorrow';
        v_when_ar := 'غدا';
      ELSIF v_lead >= 60 THEN
        v_when_en := 'in an hour';
        v_when_ar := 'بعد ساعة';
      ELSE
        v_when_en := 'in ' || v_lead || ' minutes';
        v_when_ar := 'بعد ' || v_lead || ' دقيقة';
      END IF;

      v_title_en := 'Upcoming booking';
      v_title_ar := 'حجز قادم';
      v_body_en := 'Your ' || COALESCE(v_service_name_en, 'booking') || ' is ' || v_when_en;
      v_body_ar := CASE
        WHEN v_service_name_ar IS NOT NULL THEN 'موعد حجز ' || v_service_name_ar || ' ' || v_when_ar
        ELSE 'موعد حجزك ' || v_when_ar
      END;
    END IF;

    WITH inserted AS (
      INSERT INTO public.notifications (
        user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
        payload, deep_link, booking_id
      )
      VALUES (
        v_row.recipient_user_id,
        v_type,
        'reminder',
        v_title_en,
        v_body_en,
        v_title_en,
        v_title_ar,
        v_body_en,
        v_body_ar,
        jsonb_build_object(
          'booking_id', v_booking.id,
          'lead_minutes', COALESCE(v_rule.lead_minutes, null),
          'online', v_online
        ),
        v_link,
        v_booking.id
      )
      RETURNING id
    )
    UPDATE public.booking_reminders
    SET status = 'sent', notification_id = (SELECT id FROM inserted)
    WHERE id = v_row.id;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Push worker HTTP timeout
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.famy_invoke_send_push_notifications()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_project_url text;
  v_worker_secret text;
  v_url text;
BEGIN
  SELECT ds.decrypted_secret INTO v_worker_secret
  FROM vault.decrypted_secrets ds
  WHERE ds.name = 'notification_worker_secret'
  LIMIT 1;

  SELECT ds.decrypted_secret INTO v_project_url
  FROM vault.decrypted_secrets ds
  WHERE ds.name = 'project_url'
  LIMIT 1;

  IF v_worker_secret IS NULL OR v_project_url IS NULL THEN
    RAISE NOTICE 'famy_invoke_send_push_notifications skipped: vault secrets notification_worker_secret and/or project_url missing';
    RETURN;
  END IF;

  v_url := rtrim(v_project_url, '/') || '/functions/v1/send-push-notifications';

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-worker-secret', v_worker_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
END;
$function$;
