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
--      2. Stand-alone date and time tokens are removed, each optionally a
--         range (« - » or «–» between two of the same kind):
--           d{1,2}[-./ ]d{1,2}[-./ ]d{2,4}, d{4}[-./ ]d{1,2}[-./ ]d{1,2},
--           d{1,2}[-./]d{1,2} (short date such as 12/12), d{1,2}:d{2}.
--         A token is only removed when no digit sits 3 or fewer characters
--         away on either side, so a phone cannot hide inside or next to one
--         («0101 - 12/34 - 5678», «010 12/12/2026» stay blocked).
--      3. Blocked when one run of 8 or more digits remains, where at most 3
--         separator characters may sit between neighbouring digits:
--         space, tab, CR, LF, no-break space, - – — . / * , ، ٫ ٬ ( ) + _ :
--         (so 010 - 1234 - 5678, 010/1234/5678, 010*1234*5678,
--         010,1234,5678 and «اتصل 0101 234 5678» stay blocked).
--      4. Email rule, 'contact_masked' text and ERRCODE are unchanged.
--    All quantifiers are bounded; no catastrophic backtracking.
--    Mirrored by containsContactInfo() in src/lib/chat/contactFilter.ts; the
--    shared cases in src/lib/chat/__tests__/contactFilterCases.ts run against
--    both.
--
-- 2) expire_unpaid_confirmed_bookings: never cancel a lesson whose money is
--    held. The paid check only looked for a captured payment, so an online
--    lesson paid by bank transfer with a receipt waiting for review
--    (manual_transfer, pending_review, proof_path set) could be cancelled.
--    It now skips every booking where public.booking_money_held(b.id) is true,
--    and records cancelled_at = now() (cancelled_by NULL = system), like
--    expire_pending_bookings.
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
  v_date constant text :=
    '(?:[0-9]{1,2}[-./ ][0-9]{1,2}[-./ ][0-9]{2,4}'
    || '|[0-9]{4}[-./ ][0-9]{1,2}[-./ ][0-9]{1,2}'
    || '|[0-9]{1,2}[-./][0-9]{1,2})';
  v_time constant text := '[0-9]{1,2}:[0-9]{2}';
BEGIN
  -- Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits -> ASCII
  normalized := translate(
    COALESCE(NEW.body, ''),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  -- remove stand-alone date and time tokens (no digit 3 or fewer characters away)
  normalized := regexp_replace(
    normalized,
    '(?<![0-9][^0-9]{0,3})'
      || '(?:' || v_date || '(?: ?[-–] ?' || v_date || ')?'
      || '|' || v_time || '(?: ?[-–] ?' || v_time || ')?)'
      || '(?![^0-9]{0,3}[0-9])',
    ' ',
    'g'
  );
  -- one run of 8+ digits, at most 3 separator characters between digits
  IF normalized ~ '[0-9](?:[-–— \t\n\r ./*,،٫٬()+_:]{0,3}[0-9]){7}' THEN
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
    v_deadline := LEAST(
      COALESCE(v_row.status_changed_at, v_row.created_at)
        + (v_settings.confirmed_unpaid_hours_after_confirm * interval '1 hour'),
      v_row.start_at - (v_settings.confirmed_unpaid_minutes_before_start * interval '1 minute')
    );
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
