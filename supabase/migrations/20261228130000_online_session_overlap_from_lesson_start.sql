-- Only shared attendance from bookings.start_at counts toward lesson overlap.
-- Room open time and participant presence rules are unchanged.

CREATE OR REPLACE FUNCTION public.online_session_overlap_minutes(p_booking_id uuid)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_ignore interval;
  v_end_cap timestamptz;
  v_customer numeric := 0;
  v_provider numeric := 0;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RETURN 0; END IF;

  SELECT make_interval(secs => s.disconnect_ignore_seconds)
  INTO v_ignore
  FROM public.online_session_settings() s;

  v_end_cap := LEAST(now(), v_booking.end_at);

  WITH raw AS (
    SELECT
      se.participant,
      se.joined_at AS start_at,
      COALESCE(se.left_at, v_end_cap) AS end_at
    FROM public.session_events se
    WHERE se.booking_id = p_booking_id
      AND se.joined_at < v_end_cap
  ), ordered AS (
    SELECT
      participant,
      start_at,
      GREATEST(end_at, start_at) AS end_at,
      lag(GREATEST(end_at, start_at)) OVER (
        PARTITION BY participant ORDER BY start_at
      ) AS prev_end
    FROM raw
  ), merged AS (
    SELECT
      participant,
      start_at,
      end_at,
      sum(CASE
        WHEN prev_end IS NULL OR start_at - prev_end > v_ignore THEN 1
        ELSE 0
      END) OVER (PARTITION BY participant ORDER BY start_at) AS grp
    FROM ordered
  ), intervals AS (
    SELECT participant, min(start_at) AS start_at, max(end_at) AS end_at
    FROM merged
    GROUP BY participant, grp
  )
  SELECT
    COALESCE(sum(
      EXTRACT(epoch FROM (
        LEAST(c.end_at, p.end_at) - GREATEST(c.start_at, p.start_at, v_booking.start_at)
      )) / 60.0
    ), 0)
  INTO v_customer
  FROM intervals c
  JOIN intervals p ON p.participant = 'provider'
  WHERE c.participant = 'customer'
    AND c.end_at > c.start_at
    AND p.end_at > p.start_at
    AND LEAST(c.end_at, p.end_at) > GREATEST(c.start_at, p.start_at, v_booking.start_at);

  RETURN GREATEST(v_customer, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.online_session_overlap_minutes(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.online_session_overlap_minutes(uuid) TO service_role;