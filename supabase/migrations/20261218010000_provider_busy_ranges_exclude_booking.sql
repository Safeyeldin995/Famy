-- D6 (PR #932): the reschedule picker must not count the booking being moved as busy.
-- respond_reschedule('accept') already excludes it through check_booking_slot(..., booking_id).
-- provider_busy_ranges gains an optional p_exclude_booking_id (default NULL: existing callers
-- unchanged). It is honoured only when the caller is that booking's customer or provider, so
-- nobody can hide another person's booking. Latest previous body:
-- 20261125160100_scheduling_audit_high_fixes.sql:3.

DROP FUNCTION IF EXISTS public.provider_busy_ranges(uuid, timestamptz, timestamptz);

CREATE OR REPLACE FUNCTION public.provider_busy_ranges(
  p_provider_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_exclude_booking_id uuid DEFAULT NULL
)
RETURNS TABLE(start_at timestamptz, end_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.start_at, b.end_at
  FROM public.bookings b
  WHERE b.provider_id = p_provider_id
    AND b.status IN (
      'pending',
      'confirmed',
      'on_the_way',
      'arrived',
      'arrival_confirmed',
      'in_progress',
      'completion_requested'
    )
    AND b.start_at < p_to
    AND b.end_at > p_from
    AND NOT (
      p_exclude_booking_id IS NOT NULL
      AND b.id = p_exclude_booking_id
      AND (
        b.customer_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.providers p
          WHERE p.id = b.provider_id AND p.profile_id = auth.uid()
        )
      )
    );
$$;

REVOKE EXECUTE ON FUNCTION public.provider_busy_ranges(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_busy_ranges(uuid, timestamptz, timestamptz, uuid) TO authenticated;
