-- Admin online lessons report: average attended time from bookings.start_at (#1020 follow-up).
-- Early room time must not inflate avg_attended_minutes; pay overlap already uses lesson start.

CREATE OR REPLACE FUNCTION public.admin_online_lessons_report_metrics(
  p_from timestamptz,
  p_to timestamptz,
  p_service_id uuid DEFAULT NULL,
  p_provider_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_requests bigint := 0;
  v_confirmed bigint := 0;
  v_paid bigint := 0;
  v_joined bigint := 0;
  v_funnel_completed bigint := 0;
  v_completed bigint := 0;
  v_gross numeric := 0;
  v_commission numeric := 0;
  v_teacher_earnings numeric := 0;
  v_wallet_refund_credits numeric := 0;
  v_wallet_used numeric := 0;
  v_join_rate numeric := 0;
  v_avg_duration_min numeric := 0;
  v_no_show_reports bigint := 0;
  v_open_issue_reports bigint := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to <= p_from THEN
    RAISE EXCEPTION 'Invalid report period' USING ERRCODE = '23514';
  END IF;

  WITH scoped AS (
    SELECT b.*
    FROM public.bookings b
    WHERE b.deleted_at IS NULL
      AND b.service_mode = 'online'
      AND b.created_at >= p_from
      AND b.created_at < p_to
      AND (p_service_id IS NULL OR b.service_id = p_service_id)
      AND (p_provider_id IS NULL OR b.provider_id = p_provider_id)
  ),
  confirmed_booking AS (
    SELECT DISTINCT s.id AS booking_id
    FROM scoped s
    WHERE EXISTS (
      SELECT 1
      FROM public.booking_status_history h
      WHERE h.booking_id = s.id
        AND h.to_status = 'confirmed'
    )
  ),
  paid_booking AS (
    SELECT DISTINCT s.id AS booking_id
    FROM scoped s
    WHERE EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.booking_id = s.id
        AND p.status = 'captured'
        AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
    )
  ),
  joined_booking AS (
    SELECT s.id AS booking_id
    FROM scoped s
    WHERE public.online_session_participant_present(s.id, 'customer')
      AND public.online_session_participant_present(s.id, 'provider')
  )
  SELECT
    count(*)::bigint,
    count(*) FILTER (WHERE cb.booking_id IS NOT NULL)::bigint,
    count(*) FILTER (WHERE pb.booking_id IS NOT NULL)::bigint,
    count(*) FILTER (WHERE jb.booking_id IS NOT NULL)::bigint,
    count(*) FILTER (WHERE s.status = 'completed')::bigint
  INTO v_requests, v_confirmed, v_paid, v_joined, v_funnel_completed
  FROM scoped s
  LEFT JOIN confirmed_booking cb ON cb.booking_id = s.id
  LEFT JOIN paid_booking pb ON pb.booking_id = s.id
  LEFT JOIN joined_booking jb ON jb.booking_id = s.id;

  SELECT
    count(*)::bigint,
    COALESCE(sum(b.price_total), 0),
    COALESCE(sum(COALESCE(b.price_commission_amount, 0)), 0),
    COALESCE(sum(COALESCE(b.price_provider_net, 0)), 0)
  INTO v_completed, v_gross, v_commission, v_teacher_earnings
  FROM public.bookings b
  WHERE b.deleted_at IS NULL
    AND b.service_mode = 'online'
    AND b.status = 'completed'
    AND b.completed_at >= p_from
    AND b.completed_at < p_to
    AND (p_service_id IS NULL OR b.service_id = p_service_id)
    AND (p_provider_id IS NULL OR b.provider_id = p_provider_id);

  SELECT COALESCE(sum(e.amount), 0)
  INTO v_wallet_refund_credits
  FROM public.customer_wallet_entries e
  JOIN public.bookings b ON b.id = e.booking_id
  WHERE e.direction = 'credit'
    AND e.reason IN ('provider_cancelled', 'customer_cancelled_refund')
    AND e.created_at >= p_from
    AND e.created_at < p_to
    AND b.service_mode = 'online'
    AND (p_service_id IS NULL OR b.service_id = p_service_id)
    AND (p_provider_id IS NULL OR b.provider_id = p_provider_id);

  SELECT COALESCE(sum(
    CASE
      WHEN e.direction = 'debit' AND e.reason = 'checkout_spend' THEN e.amount
      WHEN e.direction = 'credit' AND e.reason = 'checkout_release' THEN -e.amount
      ELSE 0
    END
  ), 0)
  INTO v_wallet_used
  FROM public.customer_wallet_entries e
  JOIN public.bookings b ON b.id = e.booking_id
  WHERE e.reason IN ('checkout_spend', 'checkout_release')
    AND e.created_at >= p_from
    AND e.created_at < p_to
    AND b.service_mode = 'online'
    AND (p_service_id IS NULL OR b.service_id = p_service_id)
    AND (p_provider_id IS NULL OR b.provider_id = p_provider_id);

  WITH lesson_window AS (
    SELECT b.id
    FROM public.bookings b
    WHERE b.deleted_at IS NULL
      AND b.service_mode = 'online'
      AND b.start_at >= p_from
      AND b.start_at < p_to
      AND b.status IN ('completed', 'confirmed', 'cancelled', 'no_show')
      AND (p_service_id IS NULL OR b.service_id = p_service_id)
      AND (p_provider_id IS NULL OR b.provider_id = p_provider_id)
  ),
  joined_flags AS (
    SELECT
      lw.id,
      public.online_session_participant_present(lw.id, 'customer') AS customer_joined,
      public.online_session_participant_present(lw.id, 'provider') AS provider_joined
    FROM lesson_window lw
  ),
  duration_stats AS (
    SELECT avg(participant_minutes) AS avg_min
    FROM (
      SELECT
        SUM(
          GREATEST(
            EXTRACT(
              epoch FROM (
                COALESCE(se.left_at, LEAST(now(), b.end_at)) - GREATEST(se.joined_at, b.start_at)
              )
            ),
            0
          )
        ) / 60.0 AS participant_minutes
      FROM public.session_events se
      JOIN public.bookings b ON b.id = se.booking_id
      WHERE b.deleted_at IS NULL
        AND b.service_mode = 'online'
        AND b.start_at >= p_from
        AND b.start_at < p_to
        AND (p_service_id IS NULL OR b.service_id = p_service_id)
        AND (p_provider_id IS NULL OR b.provider_id = p_provider_id)
      GROUP BY se.booking_id, se.participant
    ) per_participant
  )
  SELECT
    CASE WHEN count(*) = 0 THEN 0
      ELSE round(
        (count(*) FILTER (WHERE customer_joined AND provider_joined))::numeric / count(*)::numeric,
        4
      )
    END,
    COALESCE((SELECT avg_min FROM duration_stats), 0)
  INTO v_join_rate, v_avg_duration_min
  FROM joined_flags;

  SELECT count(*)::bigint
  INTO v_no_show_reports
  FROM public.no_show_reports r
  JOIN public.bookings b ON b.id = r.booking_id
  WHERE r.created_at >= p_from
    AND r.created_at < p_to
    AND b.service_mode = 'online'
    AND (p_service_id IS NULL OR b.service_id = p_service_id)
    AND (p_provider_id IS NULL OR b.provider_id = p_provider_id);

  SELECT count(*)::bigint
  INTO v_open_issue_reports
  FROM public.online_lesson_issue_reports r
  JOIN public.bookings b ON b.id = r.booking_id
  WHERE r.status = 'open'
    AND b.service_mode = 'online'
    AND r.created_at >= p_from
    AND r.created_at < p_to
    AND (p_service_id IS NULL OR b.service_id = p_service_id)
    AND (p_provider_id IS NULL OR b.provider_id = p_provider_id);

  RETURN jsonb_build_object(
    'requests', v_requests,
    'confirmed', v_confirmed,
    'paid', v_paid,
    'joined', v_joined,
    'funnel_completed', v_funnel_completed,
    'completed', v_completed,
    'gross_lesson_value', v_gross,
    'famy_commission', v_commission,
    'teacher_earnings', v_teacher_earnings,
    'wallet_refund_credits', v_wallet_refund_credits,
    'wallet_credit_used', v_wallet_used,
    'confirmation_rate', CASE WHEN v_requests = 0 THEN NULL ELSE round(v_confirmed::numeric / v_requests::numeric, 4) END,
    'paid_rate', CASE WHEN v_confirmed = 0 THEN NULL ELSE round(v_paid::numeric / v_confirmed::numeric, 4) END,
    'join_rate', v_join_rate,
    'avg_attended_minutes', round(v_avg_duration_min, 2),
    'no_show_reports', v_no_show_reports,
    'open_issue_reports', v_open_issue_reports
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_online_lessons_report_metrics(timestamptz, timestamptz, uuid, uuid)
  FROM PUBLIC, anon, authenticated;