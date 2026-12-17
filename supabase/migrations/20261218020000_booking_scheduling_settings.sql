-- Issue #934: the reschedule picker read the provider's settings through
-- marketplace_provider_booking_settings, which returns no row once the provider no
-- longer passes the current marketplace checks (for example after an admin changes
-- a service's price bounds). The picker then showed no times for a booking that
-- assert_reschedule_slot would still accept.
--
-- booking_scheduling_settings returns the scheduling settings that check_booking_slot
-- (and so assert_reschedule_slot) uses for an existing booking: the provider's
-- is_active, vacation_mode, min_notice_hours, max_advance_days and buffer_minutes.
-- Only that booking's customer or its provider may read them; anyone else, a missing
-- booking and a guest all get the same 'Booking not found.' (42501).

CREATE OR REPLACE FUNCTION public.booking_scheduling_settings(p_booking_id uuid)
RETURNS TABLE (
  is_active boolean,
  vacation_mode boolean,
  min_notice_hours integer,
  max_advance_days integer,
  buffer_minutes integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.bookings b
    JOIN public.providers p ON p.id = b.provider_id
    WHERE b.id = p_booking_id
      AND (b.customer_id = v_uid OR p.profile_id = v_uid)
  ) THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.is_active, p.vacation_mode, p.min_notice_hours, p.max_advance_days, p.buffer_minutes
  FROM public.bookings b
  JOIN public.providers p ON p.id = b.provider_id
  WHERE b.id = p_booking_id;
END;
$$;

REVOKE ALL ON FUNCTION public.booking_scheduling_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_scheduling_settings(uuid) TO authenticated;
