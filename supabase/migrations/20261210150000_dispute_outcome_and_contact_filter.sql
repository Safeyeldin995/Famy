-- ============================================================
-- 1) admin_resolve_dispute: closing a dispute must settle the booking.
--
-- Before: Resolve/Reject with p_booking_status = NULL closed the dispute
-- but left the booking in 'disputed' for ever (admin_resolve_dispute
-- rejects closed disputes, admin_set_booking_status rejects disputed
-- bookings, admin_record_payment_refund needs cancelled/no_show).
--
-- After: when the new dispute status is 'resolved' or 'rejected' and the
-- booking is still 'disputed', p_booking_status is required and must be
-- 'completed' or 'cancelled'. NULL stays allowed for 'info_requested',
-- and for closing a dispute whose booking already left 'disputed' (so
-- such a dispute can still be closed instead of being stranded itself).
--
-- Signature, SECURITY DEFINER, search_path, owner (kept by CREATE OR
-- REPLACE) and grants unchanged.
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_resolve_dispute(
  p_dispute_id uuid,
  p_status text,
  p_admin_notes text DEFAULT NULL::text,
  p_booking_status text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_dispute RECORD;
  v_booking_status public.booking_status;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('info_requested', 'resolved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid dispute status.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispute not found.' USING ERRCODE = '42501'; END IF;
  IF v_dispute.status IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION 'This dispute has already been closed.' USING ERRCODE = '23514';
  END IF;

  IF p_status IN ('resolved', 'rejected') AND (p_admin_notes IS NULL OR btrim(p_admin_notes) = '') THEN
    RAISE EXCEPTION 'Resolution notes are required to resolve or reject a dispute.' USING ERRCODE = '23514';
  END IF;

  IF p_status IN ('resolved', 'rejected') AND p_booking_status IS NULL THEN
    SELECT status INTO v_booking_status
      FROM public.bookings WHERE id = v_dispute.booking_id FOR UPDATE;
    IF v_booking_status = 'disputed' THEN
      RAISE EXCEPTION 'A booking outcome (completed or cancelled) is required to resolve or reject a dispute.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_booking_status IS NOT NULL THEN
    IF p_status NOT IN ('resolved', 'rejected') THEN
      RAISE EXCEPTION 'Booking status can only be set when resolving or rejecting a dispute.' USING ERRCODE = '23514';
    END IF;
    IF p_booking_status NOT IN ('completed', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid booking resolution status.' USING ERRCODE = '23514';
    END IF;
    PERFORM set_config('app.dispute_resolution_in_progress', 'on', true);
    UPDATE public.bookings SET status = p_booking_status::public.booking_status
      WHERE id = v_dispute.booking_id AND status = 'disputed';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Booking is no longer in disputed status.' USING ERRCODE = '23514';
    END IF;
  END IF;

  UPDATE public.disputes SET
    status = p_status,
    admin_notes = COALESCE(NULLIF(btrim(p_admin_notes), ''), admin_notes),
    resolved_by = CASE WHEN p_status IN ('resolved', 'rejected') THEN v_uid ELSE resolved_by END,
    resolved_at = CASE WHEN p_status IN ('resolved', 'rejected') THEN now() ELSE resolved_at END,
    updated_at = now()
  WHERE id = p_dispute_id;

  RETURN p_dispute_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_resolve_dispute(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_dispute(uuid, text, text, text) TO authenticated, service_role;

-- ============================================================
-- 2) messages_block_contact: Arabic digits counted, dates and times allowed.
--
-- Before: every non-digit was stripped and any 7+ digits in total were
-- blocked, so «الساعة 10:30 يوم 12/12/2026» was rejected, while Arabic-
-- Indic digits (٠-٩, ۰-۹) bypassed the filter entirely.
--
-- After:
--   1. Arabic-Indic and Extended Arabic-Indic digits are normalised to ASCII.
--   2. Stand-alone date and time tokens are removed: d{1,2}[-./ ]d{1,2}[-./ ]d{2,4},
--      d{4}[-./ ]d{1,2}[-./ ]d{1,2}, and d{1,2}:d{2} (optionally a range
--      such as 10:30-12:00). A token only counts as a date or time when no
--      digit touches it, directly or across one character, so a phone cannot
--      hide inside one (e.g. «010 12/12/2026» is not exempt).
--   3. Every remaining non-digit character is stripped.
--   4. 8 or more remaining digits are blocked (so 010-1234-5678,
--      010/1234/5678, 010*1234*5678 and 010,1234,5678 stay blocked).
-- All quantifiers are bounded, so there is no catastrophic backtracking.
-- The email rule, error text 'contact_masked' and ERRCODE are unchanged.
-- Mirrored by containsContactInfo() in src/lib/chat/contactFilter.ts
-- (shared by the web app and, through @shared, the mobile app).
--
-- Not SECURITY DEFINER (unchanged); trigger itself is unchanged.
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_messages_block_contact()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  normalized text;
  digits text;
BEGIN
  -- Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits -> ASCII
  normalized := translate(
    COALESCE(NEW.body, ''),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  -- remove stand-alone date and time tokens, then strip every non-digit
  digits := regexp_replace(
    regexp_replace(
      normalized,
      '(?<![0-9][^0-9]?)'
        || '(?:[0-9]{1,2}[-./ ][0-9]{1,2}[-./ ][0-9]{2,4}'
        || '|[0-9]{4}[-./ ][0-9]{1,2}[-./ ][0-9]{1,2}'
        || '|[0-9]{1,2}:[0-9]{2}(?: ?[-–] ?[0-9]{1,2}:[0-9]{2})?)'
        || '(?![^0-9]?[0-9])',
      ' ',
      'g'
    ),
    '[^0-9]', '', 'g'
  );
  IF length(digits) >= 8 THEN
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

