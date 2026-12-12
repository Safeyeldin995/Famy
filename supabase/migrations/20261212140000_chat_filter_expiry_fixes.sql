-- ============================================================
-- 20261212140000_chat_filter_expiry_fixes
--
-- 1) messages_block_contact: block one phone-shaped run, not a digit total.
--
--    Before: after removing dates and times, every non-digit was stripped and
--    8 or more digits IN TOTAL were blocked, so ordinary messages such as
--    «الحصة 5:30 يوم 12/12 والسعر 1500 جنيه» or
--    «الصفحات من 120 إلى 135 والواجب صفحة 140» were rejected.
--
--    After:
--      1. Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits -> ASCII.
--      2. Every run of 2 or more separator characters becomes one space.
--         Separators: whitespace, no-break space, - – — . / * , ، ٫ ٬ ( ) _ :
--         | ~ # " ؛ ـ. So «010    1234    5678» and «010 ... 1234 ... 5678»
--         cannot stretch a phone out. «+» is not a separator, so
--         «1000 + 2500 = 3500» is allowed (a leading +20 is still caught by
--         its digits).
--      3. Stand-alone date and time tokens are removed:
--           DATE  d{1,2}[-./ ]d{1,2}[-./ ]d{2,4} | d{4}[-./ ]d{1,2}[-./ ]d{1,2}
--                 | d{1,2}[-./]d{1,2} (short date such as 12/12)
--           TIME  d{1,2}:d{2}
--         a range of two DATEs or two TIMEs («-», «–» or a space between),
--         and DATE then TIME or TIME then DATE (a space, «,» or «،» between),
--         e.g. «12/12/2026 10:30». A token is only removed when no digit
--         sits 3 or fewer characters away on either side, so a phone cannot
--         hide inside or next to one («0101 - 12/34 - 5678»,
--         «010 12/12/2026» stay blocked).
--      4. Blocked when one run of 8 or more digits remains, with at most one
--         separator (or «=») between neighbouring digits: 010-1234-5678,
--         010/1234/5678, 010*1234*5678, 010,1234,5678, 010|1234|5678,
--         010=1234=5678, «اتصل 0101 234 5678» are blocked.
--      5. Email rule, 'contact_masked' text and ERRCODE are unchanged.
--    Not exempted: comma lists of small numbers such as «12, 13, 14, 15»
--    stay blocked, because they cannot be told apart from a phone written as
--    «01, 01, 23, 45, 67, 8».
--    Quantifiers are bounded (the separator collapse is one character class
--    repeated, which is linear); no catastrophic backtracking.
--    Mirrored by containsContactInfo() in src/lib/chat/contactFilter.ts; the
--    shared cases in src/lib/chat/__tests__/contactFilterCases.ts and a
--    random sample run against both.
--
-- 2) expire_unpaid_confirmed_bookings:
--    a. Never cancel a lesson whose money is held. The paid check only looked
--       for a captured payment, so an online lesson paid by bank transfer
--       with a receipt waiting for review (manual_transfer, pending_review,
--       proof_path set) could be cancelled. The selection now uses
--       NOT public.booking_money_held(b.id), which also covers the captured
--       online/manual_transfer payment the old NOT EXISTS checked.
--    b. Grace after a rejected receipt: when a transfer receipt was rejected
--       (payments.status 'rejected', rejection time = reviewed_at, set by
--       provider_review_manual_payment), the deadline is at least
--       reviewed_at + 2 hours, but never later than start_at minus the
--       existing before-start margin.
--    c. Records cancelled_at = now() (cancelled_by NULL = system), like
--       expire_pending_bookings.
--
--    No booking_cancellations row is written: that table only allows
--    customer/provider/admin with a real auth user (NOT NULL + FK), its rows
--    are shown as "cancelled by <role>" in the web and mobile apps, and
--    provider_performance_stats_core counts them against the tutor. A system
--    expiry is recorded the same way as expire_pending_bookings (status,
--    cancellation_reason, cancelled_at, audit reason).
--
-- Both functions keep their signature, SECURITY, search_path, owner, grants
-- and (empty) comment: CREATE OR REPLACE keeps owner and ACL. Safe to re-run.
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
  v_date constant text :=
    '(?:[0-9]{1,2}[-./ ][0-9]{1,2}[-./ ][0-9]{2,4}'
    || '|[0-9]{4}[-./ ][0-9]{1,2}[-./ ][0-9]{1,2}'
    || '|[0-9]{1,2}[-./][0-9]{1,2})';
  v_time constant text := '[0-9]{1,2}:[0-9]{2}';
  v_range constant text := '[-\u2013 ]';
  v_join constant text := '[ ,\u060c]';
  v_dates text;
  v_times text;
BEGIN
  v_dates := v_date || '(?:' || v_range || v_date || ')?';
  v_times := v_time || '(?:' || v_range || v_time || ')?';
  -- Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits -> ASCII
  normalized := translate(
    COALESCE(NEW.body, ''),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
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
      || '|' || v_times || ')'
      || '(?![^0-9]{0,3}[0-9])',
    ' ',
    'g'
  );
  -- one run of 8+ digits, at most one separator (or =) between digits
  IF normalized ~ ('[0-9](?:[' || v_sep || '=]?[0-9]){7}') THEN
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
  v_rejected_at timestamptz;
  v_count integer := 0;
  v_updated integer;
BEGIN
  SELECT * INTO v_settings FROM public.booking_expiry_settings() LIMIT 1;

  FOR v_row IN
    SELECT b.*
    FROM public.bookings b
    WHERE b.service_mode = 'online'
      AND b.status = 'confirmed'
      -- Captured online/transfer payment, or a transfer receipt waiting for
      -- review: the money is held, never expire it.
      AND NOT public.booking_money_held(b.id)
    ORDER BY b.start_at, b.id
    FOR UPDATE SKIP LOCKED
  LOOP
    v_deadline := LEAST(
      COALESCE(v_row.status_changed_at, v_row.created_at)
        + (v_settings.confirmed_unpaid_hours_after_confirm * interval '1 hour'),
      v_row.start_at - (v_settings.confirmed_unpaid_minutes_before_start * interval '1 minute')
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
        LEAST(
          v_rejected_at + interval '2 hours',
          v_row.start_at - (v_settings.confirmed_unpaid_minutes_before_start * interval '1 minute')
        )
      );
    END IF;

    IF now() < v_deadline THEN
      CONTINUE;
    END IF;

    PERFORM set_config('app.audit_reason', 'unpaid_confirmed_expired', true);
    UPDATE public.bookings
    SET status = 'cancelled',
        cancellation_reason = 'Payment deadline passed before the online lesson.',
        cancelled_at = now(),
        cancelled_by = NULL,
        status_changed_at = now(),
        status_changed_by = NULL
    WHERE id = v_row.id AND status = 'confirmed';

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated > 0 THEN
      PERFORM public.restore_customer_wallet_checkout_debit(v_row.id);
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$function$;
