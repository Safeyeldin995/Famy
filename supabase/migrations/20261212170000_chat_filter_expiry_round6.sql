-- ============================================================
-- Round 6: chat contact filter and unpaid online lesson expiry.
--
-- 20261212140000_chat_filter_expiry_fixes is already applied as it was
-- merged; this migration ships the improvements that were lost before merge
-- (commit 2b32e9f9) plus the round 6 fixes. Each function starts from its
-- live Production definition and keeps its signature, SECURITY, search_path,
-- owner, grants and (empty) comment: CREATE OR REPLACE keeps owner and ACL.
-- No DROP, no CASCADE. Safe to re-run.
--
-- 1) tg_messages_block_contact (chat contact filter). Steps:
--      1. Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits -> ASCII.
--      2. Soft joins: « - », « + », «, » or «، » between two stand-alone
--         groups of 4 digits or fewer becomes one mark character (U+E000),
--         so «1500 - 2000» and «250 + 150 + 100» are not one phone run.
--      3. Every run of 2 or more separator characters becomes one space.
--         Separators: whitespace, no-break space, - – — . / * , ، ٫ ٬ ( ) _ :
--         | ~ # " ؛ ـ. «+» is not a separator.
--      4. Stand-alone date and time tokens are removed:
--           YEAR  (19|20)dd
--           DATE  d{1,2}[-./ ]d{1,2}[-./ ](YEAR|dd) | YEAR[-./ ]d{1,2}[-./ ]d{1,2}
--                 | d{1,2}[-./]d{1,2}
--           TIME  hour 0-23 : minute 00-59
--         Hours, minutes and 4-digit years are checked, so phone-shaped
--         «dates» such as «01/01/2345 6:78» are not removed. Also removed: a
--         year range YEAR[-/]YEAR («2025-2026»), a range of two DATEs («-», «–», a space or a soft join between),
--         two TIMEs (the same, or «,» «،»: «10:30, 11:30»), and DATE then
--         TIME or TIME then DATE with one separator or soft join between
--         («12/12/2026 10:30», «15/12 - 10:30», «2026-12-15 17:30»).
--         A token is only removed when no digit sits 3 or fewer characters
--         away on either side, so a phone cannot hide inside or next to one.
--      5. A stand-alone run of exactly 8 digits starting with 3-9 (an order
--         or reference number such as «رقم الطلب 34567890») is removed. It
--         is not joined to any other digit, so it cannot be an Egyptian
--         mobile (01x + 8 digits) or a +20 / 20 number. 8-digit numbers that
--         start with 0, 1 or 2 stay blocked («رقم الطلب 12345678»): 0 is a
--         phone prefix, 1x xxxxxx is most of a mobile written without its 0,
--         and 2 is the Cairo landline and +20 prefix.
--      6. Blocked when
--         a. one run of 8+ digits remains with at most one separator (or «=»)
--            between neighbouring digits (a soft join breaks this run), or
--         b. a run joined by separators, «=», «+» or soft joins starts with 0
--            and has 8+ digits («010 - 1234 - 5678», «010+1234+5678»), or
--         c. such a run has 10+ digits («10 - 1234 - 5678»; a +20 number has
--            11+ digits), or
--         d. the body has an email address (unchanged).
--    The 'contact_masked' text and ERRCODE are unchanged. Every quantifier
--    is bounded. Mirrored by containsContactInfo() in
--    src/lib/chat/contactFilter.ts; the shared cases in
--    src/lib/chat/__tests__/contactFilterCases.ts and a random sample run
--    against both.
--
-- 2) expire_unpaid_confirmed_bookings:
--    a. Minimum time to pay: deadline = later of (earlier of confirm + N
--       hours and start − M minutes) and confirm + 30 minutes, never after
--       start_at.
--    b. Grace after a rejected transfer receipt (payments.status 'rejected',
--       reviewed_at = rejection time): the deadline is at least
--       reviewed_at + 2 hours, never later than start_at − M minutes.
--    c. On cancel, the customer and the tutor get their own notification
--       (type booking_cancelled, payload reason 'unpaid_expired', deep link
--       /online/lessons/{id} like tg_booking_notify for online lessons).
--       Mirrored by onlineLessonPaymentDeadline() in
--       src/lib/online/onlineLessonPaymentDeadline.ts.
--
-- 3) tg_booking_notify: skips the generic "Booking cancelled" customer
--    notification while expire_unpaid_confirmed_bookings cancels
--    (app.unpaid_expiry_in_progress), so the customer is not told twice.
--    The chat system message is unchanged.
--
-- 4) provider_booking_payment: also returns receipt_rejected_at (latest
--    rejected transfer receipt), so the tutor app shows the same payment
--    deadline as the cron. Customers read it from their own payments rows.
-- ============================================================

-- 1) ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_messages_block_contact()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  normalized text;
  v_sep constant text := '- \t\n\r\u00a0\u2013\u2014./*,\u060c\u066b\u066c()_:|~#"\u061b\u0640';
  v_year constant text := '(?:19|20)[0-9]{2}';
  v_date constant text :=
    '(?:[0-9]{1,2}[-./ ][0-9]{1,2}[-./ ](?:(?:19|20)[0-9]{2}|[0-9]{2})'
    || '|(?:19|20)[0-9]{2}[-./ ][0-9]{1,2}[-./ ][0-9]{1,2}'
    || '|[0-9]{1,2}[-./][0-9]{1,2})';
  v_time constant text := '(?:[01]?[0-9]|2[0-3]):[0-5][0-9]';
  v_date_range constant text := '[-\u2013 \uE000]';
  v_time_range constant text := '[-\u2013 ,\u060c\uE000]';
  v_join text;
  v_link text;
  v_dates text;
  v_times text;
BEGIN
  -- any one separator or soft-join mark (U+E000)
  v_join := '[' || v_sep || '\uE000]';
  -- what may sit between two digits of one run: a separator, =, + or a soft join
  v_link := '[' || v_sep || '=+\uE000]';
  v_dates := v_date || '(?:' || v_date_range || v_date || ')?';
  v_times := v_time || '(?:' || v_time_range || v_time || ')?';
  -- Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits -> ASCII
  normalized := translate(
    COALESCE(NEW.body, ''),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  -- soft joins between groups of 4 digits or fewer become the mark U+E000
  normalized := regexp_replace(
    normalized,
    '(?<![0-9])([0-9]{1,4})(?: - | \+ |, |\u060c )(?=[0-9]{1,4}(?:[^0-9]|$))',
    '\1' || chr(57344),
    'g'
  );
  -- every run of 2+ separator characters becomes one space
  normalized := regexp_replace(normalized, '[' || v_sep || ']{2,}', ' ', 'g');
  -- remove stand-alone date and time tokens (no digit 3 or fewer characters away)
  normalized := regexp_replace(
    normalized,
    '(?<![0-9][^0-9]{0,3})'
      || '(?:' || v_date || v_join || v_times
      || '|' || v_times || v_join || v_date
      || '|' || v_dates
      || '|' || v_times
      || '|' || v_year || '[-/]' || v_year || ')'
      || '(?![^0-9]{0,3}[0-9])',
    ' ',
    'g'
  );
  -- remove stand-alone 8-digit reference numbers that start with 3-9
  normalized := regexp_replace(
    normalized,
    '(?<![0-9]' || v_link || '?)[3-9][0-9]{7}(?!' || v_link || '?[0-9])',
    ' ',
    'g'
  );
  -- one run of 8+ digits (at most one separator or = between digits), or a
  -- run across + or soft joins that starts with 0 (8+ digits) or has 10+ digits
  IF normalized ~ ('[0-9](?:[' || v_sep || '=]?[0-9]){7}')
     OR normalized ~ ('(?<![0-9]' || v_link || '?)0(?:' || v_link || '?[0-9]){7}')
     OR normalized ~ ('[0-9](?:' || v_link || '?[0-9]){9}') THEN
    RAISE EXCEPTION 'contact_masked' USING ERRCODE = 'check_violation';
  END IF;
  -- block common email patterns
  IF NEW.body ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}' THEN
    RAISE EXCEPTION 'contact_masked' USING ERRCODE = 'check_violation';
  END IF;
  -- bump conversation updated_at
  UPDATE public.conversations SET updated_at = now() WHERE id = NEW.conversation_id;
  RETURN NEW;
END $function$;

-- 2) ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_unpaid_confirmed_bookings()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_settings record;
  v_row RECORD;
  v_deadline timestamptz;
  v_confirmed_at timestamptz;
  v_before_start timestamptz;
  v_rejected_at timestamptz;
  v_provider_user uuid;
  v_count integer := 0;
  v_updated integer;
BEGIN
  SELECT * INTO v_settings FROM public.booking_expiry_settings() LIMIT 1;

  FOR v_row IN
    SELECT b.*
    FROM public.bookings b
    WHERE b.service_mode = 'online'
      AND b.status = 'confirmed'
      AND NOT EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.booking_id = b.id
          AND p.status = 'captured'
          AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
      )
      -- A transfer receipt waiting for review is money held: never expire it.
      AND NOT public.booking_money_held(b.id)
    ORDER BY b.start_at, b.id
    FOR UPDATE SKIP LOCKED
  LOOP
    v_confirmed_at := COALESCE(v_row.status_changed_at, v_row.created_at);
    v_before_start := v_row.start_at
      - (v_settings.confirmed_unpaid_minutes_before_start * interval '1 minute');
    v_deadline := LEAST(
      v_confirmed_at + (v_settings.confirmed_unpaid_hours_after_confirm * interval '1 hour'),
      v_before_start
    );
    -- At least 30 minutes to pay after the tutor confirms, never after the start.
    v_deadline := LEAST(
      GREATEST(v_deadline, v_confirmed_at + interval '30 minutes'),
      v_row.start_at
    );

    -- A rejected transfer receipt gives the customer 2 hours to pay again,
    -- never past the before-start margin.
    SELECT max(p.reviewed_at) INTO v_rejected_at
    FROM public.payments p
    WHERE p.booking_id = v_row.id
      AND p.status = 'rejected'
      AND p.payment_method_type = 'manual_transfer';
    IF v_rejected_at IS NOT NULL THEN
      v_deadline := GREATEST(
        v_deadline,
        LEAST(v_rejected_at + interval '2 hours', v_before_start)
      );
    END IF;

    IF now() < v_deadline THEN
      CONTINUE;
    END IF;

    PERFORM set_config('app.audit_reason', 'unpaid_confirmed_expired', true);
    -- tg_booking_notify skips its generic cancel notification; ours follow.
    PERFORM set_config('app.unpaid_expiry_in_progress', 'on', true);
    UPDATE public.bookings
    SET status = 'cancelled',
        cancellation_reason = 'Payment deadline passed before the online lesson.',
        cancelled_at = now(),
        cancelled_by = NULL,
        status_changed_at = now(),
        status_changed_by = NULL
    WHERE id = v_row.id AND status = 'confirmed';

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    PERFORM set_config('app.unpaid_expiry_in_progress', 'off', true);
    IF v_updated > 0 THEN
      PERFORM public.restore_customer_wallet_checkout_debit(v_row.id);

      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        v_row.customer_id, 'booking_cancelled', 'booking',
        'Payment time ended, booking cancelled',
        'We did not receive your payment before the deadline, so we cancelled this booking. You can book a new time.',
        'Payment time ended, booking cancelled', 'انتهت مهلة الدفع فألغينا الحجز',
        'We did not receive your payment before the deadline, so we cancelled this booking. You can book a new time.',
        'لم يصلنا الدفع قبل نهاية المهلة، ويمكنك حجز موعد جديد',
        jsonb_build_object('booking_id', v_row.id, 'reason', 'unpaid_expired'),
        '/online/lessons/' || v_row.id, v_row.id
      );

      SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_row.provider_id;
      IF v_provider_user IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
        VALUES (
          v_provider_user, 'booking_cancelled', 'booking',
          'Booking cancelled for non-payment',
          'The customer did not pay before the deadline, so this booking was cancelled automatically.',
          'Booking cancelled for non-payment', 'ألغي الحجز لعدم الدفع',
          'The customer did not pay before the deadline, so this booking was cancelled automatically.',
          'لم يدفع العميل قبل نهاية المهلة، فألغي هذا الحجز تلقائيا',
          jsonb_build_object('booking_id', v_row.id, 'reason', 'unpaid_expired'),
          '/online/lessons/' || v_row.id, v_row.id
        );
      END IF;

      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$function$;

-- 3) ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_booking_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_provider_user uuid;
  v_customer_name text;
  v_service_name text;
  v_service_name_ar text;
  v_is_online boolean;
  v_conversation_id uuid;
  v_customer_link text;
  v_provider_link text;
  v_auto_hours numeric;
  v_auto_hours_n integer;
  v_hours_en text;
  v_hours_ar text;
BEGIN
  SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = NEW.provider_id;
  SELECT full_name INTO v_customer_name FROM public.profiles WHERE id = NEW.customer_id;
  SELECT name_en, name_ar INTO v_service_name, v_service_name_ar FROM public.services WHERE id = NEW.service_id;
  v_is_online := COALESCE(NEW.service_mode, 'in_person') = 'online';
  SELECT id INTO v_conversation_id FROM public.conversations WHERE booking_id = NEW.id;
  -- Online lessons live on the /online web surface; the mobile apps map this
  -- path to their own booking screens (mapNotificationDeepLink).
  IF v_is_online THEN
    v_customer_link := '/online/lessons/' || NEW.id;
    v_provider_link := '/online/lessons/' || NEW.id;
  ELSE
    v_customer_link := '/booking/' || NEW.id;
    v_provider_link := '/pro/booking/' || NEW.id;
  END IF;

  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    IF v_provider_user IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        v_provider_user, 'booking_request', 'booking',
        'New booking request',
        COALESCE(v_customer_name, 'A customer') || ' requested ' || COALESCE(v_service_name, 'a service'),
        'New booking request', 'طلب حجز جديد',
        COALESCE(v_customer_name, 'A customer') || ' requested ' || COALESCE(v_service_name, 'a service'),
        COALESCE(v_customer_name, 'عميل') || ' طلب ' || COALESCE(v_service_name_ar, v_service_name, 'خدمة'),
        jsonb_build_object('booking_id', NEW.id), v_provider_link, NEW.id
      );
    END IF;
    -- The customer also gets a record that the request was sent and what happens next.
    INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
    VALUES (
      NEW.customer_id, 'booking_requested', 'booking',
      'Request sent',
      CASE WHEN v_is_online
        THEN 'Your lesson request was sent to the tutor. We will tell you as soon as they accept, then you pay to confirm the lesson.'
        ELSE 'Your booking request was sent. We will tell you as soon as the provider accepts.'
      END,
      'Request sent', 'تم إرسال طلبك',
      CASE WHEN v_is_online
        THEN 'Your lesson request was sent to the tutor. We will tell you as soon as they accept, then you pay to confirm the lesson.'
        ELSE 'Your booking request was sent. We will tell you as soon as the provider accepts.'
      END,
      CASE WHEN v_is_online
        THEN 'أرسل طلب الحصة إلى المدرس، وسنبلغك فور قبوله، ثم تدفع لتأكيد الحصة'
        ELSE 'تم إرسال طلب الحجز، وسنبلغك فور قبول مقدم الخدمة'
      END,
      jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
    );
    RETURN NEW;
  END IF;

  IF TG_OP <> 'UPDATE' OR NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- #517: the automatic online attendance settlement sends its own, more
  -- precise notifications (refund amount, fee) to both sides.
  IF current_setting('app.online_absence_settle', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'confirmed' THEN
    INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
    VALUES (
      NEW.customer_id, 'booking_confirmed', 'booking',
      'Booking confirmed',
      CASE WHEN v_is_online THEN 'The tutor accepted your lesson. Pay now to confirm it.' ELSE 'Your booking has been accepted.' END,
      'Booking confirmed', CASE WHEN v_is_online THEN 'المدرس قبل الحصة' ELSE 'تم تأكيد الحجز' END,
      CASE WHEN v_is_online THEN 'The tutor accepted your lesson. Pay now to confirm it.' ELSE 'Your booking has been accepted.' END,
      CASE WHEN v_is_online THEN 'قبل المدرس طلبك، ادفع الآن لتأكيد الحصة' ELSE 'تم قبول حجزك' END,
      jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
    );
    IF v_conversation_id IS NOT NULL THEN
      PERFORM set_config('app.system_message_in_progress', 'on', true);
      INSERT INTO public.messages (conversation_id, body, system_key)
      VALUES (v_conversation_id, 'Booking confirmed.', 'booking_confirmed');
    END IF;

  ELSIF NEW.status = 'on_the_way' THEN
    INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
    VALUES (
      NEW.customer_id, 'booking_on_the_way', 'booking',
      'Your provider is on the way', 'Your provider is heading to your location.',
      'Your provider is on the way', 'مقدم الخدمة في الطريق إليك',
      'Your provider is heading to your location.', 'مقدم الخدمة في طريقه إلى موقعك',
      jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
    );
    IF v_conversation_id IS NOT NULL THEN
      PERFORM set_config('app.system_message_in_progress', 'on', true);
      INSERT INTO public.messages (conversation_id, body, system_key)
      VALUES (v_conversation_id, 'Provider is on the way.', 'on_the_way');
    END IF;

  ELSIF NEW.status = 'arrived' THEN
    INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
    VALUES (
      NEW.customer_id, 'booking_arrived', 'booking',
      'Your provider has arrived', 'Your provider reported that they have arrived. Please confirm arrival in the app.',
      'Your provider has arrived', 'وصل مقدم الخدمة',
      'Your provider reported that they have arrived. Please confirm arrival in the app.', 'أبلغ مقدم الخدمة بوصوله، أكد الوصول في التطبيق',
      jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
    );

  ELSIF NEW.status = 'arrival_confirmed' THEN
    IF v_provider_user IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        v_provider_user, 'booking_arrival_confirmed', 'booking',
        'Arrival confirmed', 'The customer confirmed your arrival. You can start the service.',
        'Arrival confirmed', 'تم تأكيد الوصول',
        'The customer confirmed your arrival. You can start the service.', 'أكد العميل وصولك، ويمكنك بدء الخدمة',
        jsonb_build_object('booking_id', NEW.id), v_provider_link, NEW.id
      );
    END IF;

  ELSIF NEW.status = 'in_progress' THEN
    INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
    VALUES (
      NEW.customer_id, 'booking_in_progress', 'booking',
      'Service started', 'Your service is now in progress.',
      'Service started', 'بدأت الخدمة',
      'Your service is now in progress.', 'خدمتك جارية الآن',
      jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
    );
    IF v_conversation_id IS NOT NULL THEN
      PERFORM set_config('app.system_message_in_progress', 'on', true);
      INSERT INTO public.messages (conversation_id, body, system_key)
      VALUES (v_conversation_id, 'Service started.', 'service_started');
    END IF;

  ELSIF NEW.status = 'completion_requested' THEN
    SELECT s.auto_complete_hours INTO v_auto_hours
    FROM public.booking_expiry_settings() s;
    v_auto_hours_n := GREATEST(1, LEAST(24, ROUND(COALESCE(v_auto_hours, 6))))::integer;
    v_hours_en := v_auto_hours_n::text || CASE WHEN v_auto_hours_n = 1 THEN ' hour' ELSE ' hours' END;
    v_hours_ar := CASE
      WHEN v_auto_hours_n = 1 THEN 'ساعة'
      WHEN v_auto_hours_n = 2 THEN 'ساعتين'
      ELSE v_auto_hours_n::text || ' ساعات'
    END;
    INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
    VALUES (
      NEW.customer_id, 'booking_completion_requested', 'booking',
      'Confirm your service',
      'Your provider marked this booking as done. Please confirm to complete it. If there is no problem, it will close automatically after ' || v_hours_en || '.',
      'Confirm your service', 'أكد إتمام الخدمة',
      'Your provider marked this booking as done. Please confirm to complete it. If there is no problem, it will close automatically after ' || v_hours_en || '.',
      'أفاد مقدم الخدمة بانتهاء الخدمة، وإذا لم تكن هناك مشكلة فسيغلق الحجز تلقائيا بعد ' || v_hours_ar,
      jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
    );
    IF v_conversation_id IS NOT NULL THEN
      PERFORM set_config('app.system_message_in_progress', 'on', true);
      INSERT INTO public.messages (conversation_id, body, system_key)
      VALUES (v_conversation_id, 'Provider marked the service as complete. Awaiting customer confirmation.', 'completion_requested');
    END IF;

  ELSIF NEW.status = 'completed' THEN
    IF current_setting('app.auto_complete_in_progress', true) = 'on' THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        NEW.customer_id, 'booking_completed', 'booking',
        'Booking completed', 'This booking was completed automatically because no problem was reported.',
        'Booking completed', 'اكتمل الحجز تلقائيا',
        'This booking was completed automatically because no problem was reported.',
        'أغلق الحجز تلقائيا لعدم الإبلاغ عن أي مشكلة',
        jsonb_build_object('booking_id', NEW.id, 'reason', 'auto_complete'), v_customer_link, NEW.id
      );
      IF v_provider_user IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
        VALUES (
          v_provider_user, 'booking_completed', 'booking',
          'Booking completed', 'This booking was completed automatically because the customer did not report a problem.',
          'Booking completed', 'اكتمل الحجز تلقائيا',
          'This booking was completed automatically because the customer did not report a problem.',
          'أغلق الحجز تلقائيا لأن العميل لم يبلغ عن مشكلة',
          jsonb_build_object('booking_id', NEW.id, 'reason', 'auto_complete'), v_provider_link, NEW.id
        );
      END IF;
    ELSIF v_provider_user IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        v_provider_user, 'booking_completed', 'booking',
        'Booking completed', 'The customer confirmed the service is complete.',
        'Booking completed', 'اكتمل الحجز',
        'The customer confirmed the service is complete.', 'أكد العميل اكتمال الخدمة',
        jsonb_build_object('booking_id', NEW.id), v_provider_link, NEW.id
      );
    END IF;
    IF v_conversation_id IS NOT NULL THEN
      PERFORM set_config('app.system_message_in_progress', 'on', true);
      INSERT INTO public.messages (conversation_id, body, system_key)
      VALUES (v_conversation_id, 'Booking completed.', 'booking_completed');
    END IF;

  ELSIF NEW.status = 'disputed' THEN
    IF v_provider_user IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        v_provider_user, 'booking_disputed', 'booking',
        'Booking disputed', 'The customer disputed this booking''s completion. Our team will review it.',
        'Booking disputed', 'حجز محل نزاع',
        'The customer disputed this booking''s completion. Our team will review it.', 'اعترض العميل على إتمام هذا الحجز، وسيراجعه فريقنا',
        jsonb_build_object('booking_id', NEW.id), v_provider_link, NEW.id
      );
    END IF;

  ELSIF NEW.status = 'no_show' THEN
    IF NEW.no_show_party = 'provider' AND v_provider_user IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        v_provider_user, 'booking_no_show', 'booking',
        'No-show reported', 'The customer reported that you did not show up for this booking.',
        'No-show reported', 'تم الإبلاغ عن عدم الحضور',
        'The customer reported that you did not show up for this booking.', 'أبلغ العميل بأنك لم تحضر لهذا الحجز',
        jsonb_build_object('booking_id', NEW.id), v_provider_link, NEW.id
      );
    ELSIF NEW.no_show_party = 'customer' THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        NEW.customer_id, 'booking_no_show', 'booking',
        'No-show reported', 'Your provider reported that you were unavailable for this booking.',
        'No-show reported', 'تم الإبلاغ عن عدم الحضور',
        'Your provider reported that you were unavailable for this booking.', 'أبلغ مقدم الخدمة بأنك لم تكن متاحا لهذا الحجز',
        jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
      );
    END IF;

  ELSIF NEW.status = 'cancelled' THEN
    -- Latest body from 20260714233000, plus an expiry skip so we do not
    -- send a second customer "declined" notification. Expiry already
    -- inserts customer + provider notifications in expire_pending_bookings().
    -- The unpaid-lesson expiry (expire_unpaid_confirmed_bookings) also sends
    -- its own customer and tutor notifications, so the generic
    -- "Booking cancelled" one is skipped for it too.
    IF NEW.cancellation_reason = 'provider_no_response'
       OR current_setting('app.pending_expiry_in_progress', true) = 'on'
       OR current_setting('app.unpaid_expiry_in_progress', true) = 'on' THEN
      NULL;
    ELSIF OLD.status = 'pending' AND NEW.cancelled_by IS DISTINCT FROM NEW.customer_id THEN
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        NEW.customer_id, 'booking_declined', 'booking',
        'Booking declined', 'Your booking request was not accepted. Please try another provider or time.',
        'Booking declined', 'تم رفض الحجز',
        'Your booking request was not accepted. Please try another provider or time.', 'لم يقبل طلب حجزك، جرب مقدم خدمة أو موعدا آخر',
        jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
      );
    ELSIF NEW.cancelled_by = NEW.customer_id THEN
      IF v_provider_user IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
        VALUES (
          v_provider_user, 'booking_cancelled', 'booking',
          CASE WHEN OLD.status = 'pending' THEN 'Request cancelled' ELSE 'Booking cancelled' END,
          CASE WHEN OLD.status = 'pending' THEN 'The customer cancelled the request before you answered.' ELSE 'The customer cancelled this booking.' END,
          CASE WHEN OLD.status = 'pending' THEN 'Request cancelled' ELSE 'Booking cancelled' END,
          CASE WHEN OLD.status = 'pending' THEN 'تم إلغاء الطلب' ELSE 'تم إلغاء الحجز' END,
          CASE WHEN OLD.status = 'pending' THEN 'The customer cancelled the request before you answered.' ELSE 'The customer cancelled this booking.' END,
          CASE WHEN OLD.status = 'pending' THEN 'ألغى العميل الطلب قبل أن ترد عليه' ELSE 'ألغى العميل هذا الحجز' END,
          jsonb_build_object('booking_id', NEW.id), v_provider_link, NEW.id
        );
      END IF;
    ELSE
      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        NEW.customer_id, 'booking_cancelled', 'booking',
        'Booking cancelled', 'Your booking was cancelled.',
        'Booking cancelled', 'تم إلغاء الحجز',
        'Your booking was cancelled.', 'تم إلغاء حجزك',
        jsonb_build_object('booking_id', NEW.id), v_customer_link, NEW.id
      );
    END IF;
    IF v_conversation_id IS NOT NULL THEN
      PERFORM set_config('app.system_message_in_progress', 'on', true);
      IF NEW.cancellation_reason = 'provider_no_response'
         OR current_setting('app.pending_expiry_in_progress', true) = 'on' THEN
        INSERT INTO public.messages (conversation_id, body, system_key)
        VALUES (v_conversation_id, 'Booking request expired.', 'booking_expired');
      ELSE
        INSERT INTO public.messages (conversation_id, body, system_key)
        VALUES (v_conversation_id, 'Booking cancelled.', 'booking_cancelled');
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 4) ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provider_booking_payment(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_booking_id IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM public.bookings b
       JOIN public.providers pr ON pr.id = b.provider_id
       WHERE b.id = p_booking_id
         AND pr.profile_id = v_uid
     ) THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT jsonb_build_object(
    'id', p.id,
    'booking_id', p.booking_id,
    'status', p.status,
    'amount', p.amount,
    'currency', p.currency,
    'payment_method_type', p.payment_method_type,
    'method', p.method,
    'payment_method_code', p.payment_method_code,
    'captured_at', p.captured_at,
    'reviewed_at', p.reviewed_at,
    'rejection_reason', p.rejection_reason,
    'payment_method_name_en', p.payment_method_name_en,
    'payment_method_name_ar', p.payment_method_name_ar,
    'has_proof', (p.proof_path IS NOT NULL),
    -- Latest rejected transfer receipt: the app shows the 2-hour grace that
    -- expire_unpaid_confirmed_bookings gives after it.
    'receipt_rejected_at', (
      SELECT max(r.reviewed_at)
      FROM public.payments r
      WHERE r.booking_id = p_booking_id
        AND r.status = 'rejected'
        AND r.payment_method_type = 'manual_transfer'
    )
  )
  INTO v_result
  FROM public.payments p
  WHERE p.booking_id = p_booking_id
  ORDER BY
    (
      p.status IN ('captured', 'partially_refunded')
      AND COALESCE((p.metadata->>'excluded_from_booking_funding')::boolean, false) = false
    ) DESC,
    p.created_at DESC,
    p.id DESC
  LIMIT 1;

  RETURN v_result;
END;
$function$;
