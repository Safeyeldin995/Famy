-- Provider earnings (#1102): redacted payment access, shared funding-payment pick,
-- full-provider summary when the booking list is capped.
--
-- Rollback (verified on migration replay):
--   DROP FUNCTION public.provider_earnings_bookings(uuid, integer);
--   DROP FUNCTION public.provider_booking_funding_payment(uuid);
--   Restore provider_booking_payment from 20261212170000_chat_filter_expiry_round6.sql.

CREATE OR REPLACE FUNCTION public.provider_booking_funding_payment(p_booking_id uuid)
RETURNS public.payments
LANGUAGE sql
STABLE
PARALLEL SAFE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p.*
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
$$;

REVOKE ALL ON FUNCTION public.provider_booking_funding_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_booking_funding_payment(uuid) TO service_role;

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
    'receipt_rejected_at', (
      SELECT max(r.reviewed_at)
      FROM public.payments r
      WHERE r.booking_id = p_booking_id
        AND r.status = 'rejected'
        AND r.payment_method_type = 'manual_transfer'
    )
  )
  INTO v_result
  FROM public.provider_booking_funding_payment(p_booking_id) p;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.provider_booking_earnings_slice(p_booking_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $slice$
DECLARE
  b public.bookings%ROWTYPE;
  v_lesson_debits numeric;
  v_online_share numeric;
  v_cancel_fee numeric;
  v_snapshotted boolean;
  v_booking_value numeric;
  v_amount numeric := 0;
  v_amount_kind text := 'net';
  v_slice text := 'excluded';
  v_period_at timestamptz;
  v_under_review boolean;
  v_provisional numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'slice', 'excluded', 'amount', 0, 'amount_kind', 'net', 'period_at', NULL, 'ledger_amount', 0
    );
  END IF;

  SELECT COALESCE(SUM(e.amount), 0) INTO v_lesson_debits
  FROM public.provider_ledger_entries e
  WHERE e.booking_id = b.id
    AND e.direction = 'debit'
    AND e.kind = 'adjustment'
    AND e.note LIKE 'lesson_report_upheld:%';

  SELECT COALESCE(SUM(e.amount), 0) INTO v_online_share
  FROM public.provider_ledger_entries e
  WHERE e.booking_id = b.id
    AND e.kind = 'online_provider_share'
    AND e.direction = 'credit';

  SELECT COALESCE(SUM(e.amount), 0) INTO v_cancel_fee
  FROM public.provider_ledger_entries e
  WHERE e.booking_id = b.id
    AND e.kind = 'cancellation_fee_provider_share'
    AND e.direction = 'credit';

  v_snapshotted := b.price_provider_net IS NOT NULL;
  v_booking_value :=
    COALESCE(b.price_subtotal, 0) + COALESCE(b.price_extras_total, 0) + COALESCE(b.price_travel_fee, 0);
  v_provisional := CASE
    WHEN v_snapshotted THEN GREATEST(0, COALESCE(b.price_provider_net, 0) - v_lesson_debits)
    ELSE v_booking_value
  END;

  SELECT
    EXISTS (
      SELECT 1 FROM public.online_lesson_issue_reports r
      WHERE r.booking_id = b.id AND r.status = 'open'
    )
    OR EXISTS (
      SELECT 1 FROM public.online_session_admin_reviews rc
      WHERE rc.booking_id = b.id AND rc.status = 'open'
    )
  INTO v_under_review;

  IF v_under_review THEN
    v_slice := 'under_review';
    v_amount := v_provisional;
    v_amount_kind := CASE WHEN v_snapshotted THEN 'net' ELSE 'booking_value' END;
    v_period_at := NULL;
  ELSIF b.status IN ('cancelled', 'no_show') THEN
    IF v_cancel_fee > 0.005 THEN
      v_slice := 'cancellation_fee';
      v_amount := v_cancel_fee;
      v_amount_kind := 'net';
      v_period_at := COALESCE(b.cancelled_at, b.status_changed_at, b.start_at);
    ELSE
      v_slice := 'excluded';
      v_amount := 0;
      v_period_at := NULL;
    END IF;
  ELSIF b.status IN ('pending', 'confirmed', 'in_progress') THEN
    v_slice := 'upcoming';
    v_amount := v_provisional;
    v_amount_kind := CASE WHEN v_snapshotted THEN 'net' ELSE 'booking_value' END;
    v_period_at := NULL;
  ELSIF b.status = 'completed' THEN
    v_slice := 'earned';
    IF v_online_share > 0.005 THEN
      v_amount := GREATEST(0, v_online_share - v_lesson_debits);
    ELSE
      v_amount := GREATEST(0, COALESCE(b.price_provider_net, 0) - v_lesson_debits);
    END IF;
    v_amount_kind := 'net';
    v_period_at := b.completed_at;
  ELSE
    v_slice := 'excluded';
    v_amount := 0;
    v_period_at := NULL;
  END IF;

  RETURN jsonb_build_object(
    'slice', v_slice,
    'amount', round(v_amount, 2),
    'amount_kind', v_amount_kind,
    'period_at', v_period_at,
    'ledger_amount', round(
      v_cancel_fee
      + GREATEST(0, v_online_share - v_lesson_debits)
      + CASE
          WHEN v_slice = 'earned' AND v_online_share <= 0.005
          THEN GREATEST(0, COALESCE(b.price_provider_net, 0) - v_lesson_debits)
          ELSE 0
        END,
      2
    )
  );
END;
$slice$;

REVOKE ALL ON FUNCTION public.provider_booking_earnings_slice(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_booking_earnings_slice(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.provider_earnings_bookings(
  p_provider_id uuid,
  p_limit integer DEFAULT 1000
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 1000);
  v_total integer := 0;
  v_now_cairo_ym text := to_char(timezone('Africa/Cairo', now()), 'YYYY-MM');
  v_last7_from date := (timezone('Africa/Cairo', now()))::date - 6;
  r record;
  v_slice jsonb;
  v_slice_name text;
  v_amount numeric;
  v_kind text;
  v_period date;
  v_cap_net numeric := 0;
  v_cap_bv numeric := 0;
  v_mtd_net numeric := 0;
  v_mtd_bv numeric := 0;
  v_l7_net numeric := 0;
  v_l7_bv numeric := 0;
  v_up_net numeric := 0;
  v_up_bv numeric := 0;
  v_completed integer := 0;
  v_has_snap_cap boolean := false;
  v_has_unsnap_cap boolean := false;
  v_has_snap_up boolean := false;
  v_has_unsnap_up boolean := false;
  v_list jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_provider_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.providers pr
       WHERE pr.id = p_provider_id AND pr.profile_id = v_uid
     ) THEN
    RAISE EXCEPTION 'Provider not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*)::integer INTO v_total
  FROM public.bookings b
  WHERE b.provider_id = p_provider_id;

  FOR r IN
    SELECT b.id AS booking_id
    FROM public.bookings b
    WHERE b.provider_id = p_provider_id
    ORDER BY b.start_at DESC
  LOOP
    v_slice := public.provider_booking_earnings_slice(r.booking_id);
    v_slice_name := v_slice->>'slice';
    v_amount := COALESCE((v_slice->>'amount')::numeric, 0);
    v_kind := COALESCE(v_slice->>'amount_kind', 'net');
    v_period := CASE
      WHEN v_slice->>'period_at' IS NULL THEN NULL
      ELSE (timezone('Africa/Cairo', (v_slice->>'period_at')::timestamptz))::date
    END;

    IF v_slice_name = 'earned' AND v_amount > 0.005 THEN
      v_cap_net := v_cap_net + v_amount;
      v_has_snap_cap := true;
      IF v_period IS NOT NULL AND to_char(v_period, 'YYYY-MM') = v_now_cairo_ym THEN
        v_mtd_net := v_mtd_net + v_amount;
      END IF;
      IF v_period IS NOT NULL AND v_period >= v_last7_from THEN
        v_l7_net := v_l7_net + v_amount;
      END IF;
      v_completed := v_completed + 1;
    ELSIF v_slice_name = 'cancellation_fee' AND v_amount > 0.005 THEN
      v_cap_net := v_cap_net + v_amount;
      v_has_snap_cap := true;
      IF v_period IS NOT NULL AND to_char(v_period, 'YYYY-MM') = v_now_cairo_ym THEN
        v_mtd_net := v_mtd_net + v_amount;
      END IF;
      IF v_period IS NOT NULL AND v_period >= v_last7_from THEN
        v_l7_net := v_l7_net + v_amount;
      END IF;
    ELSIF v_slice_name = 'upcoming' AND v_amount > 0.005 THEN
      IF v_kind = 'booking_value' THEN
        v_up_bv := v_up_bv + v_amount;
        v_has_unsnap_up := true;
      ELSE
        v_up_net := v_up_net + v_amount;
        v_has_snap_up := true;
      END IF;
    END IF;
  END LOOP;

  SELECT COALESCE(jsonb_agg(row_data ORDER BY (row_data->>'start_at') DESC), '[]'::jsonb)
  INTO v_list
  FROM (
    SELECT jsonb_build_object(
      'id', b.id,
      'price_subtotal', b.price_subtotal,
      'price_extras_total', b.price_extras_total,
      'price_travel_fee', b.price_travel_fee,
      'price_provider_net', b.price_provider_net,
      'price_commission_percent', b.price_commission_percent,
      'price_commission_amount', b.price_commission_amount,
      'start_at', b.start_at,
      'status', b.status,
      'completed_at', b.completed_at,
      'earnings', public.provider_booking_earnings_slice(b.id),
      'payment', (
        SELECT jsonb_build_object(
          'status', fp.status,
          'amount', fp.amount,
          'captured_at', fp.captured_at,
          'net_captured', CASE
            WHEN fp.status IN ('captured', 'partially_refunded') THEN
              fp.amount - COALESCE((fp.metadata->'refund'->>'amount_refunded')::numeric, 0)
            ELSE NULL
          END
        )
        FROM public.provider_booking_funding_payment(b.id) fp
      )
    ) AS row_data
    FROM public.bookings b
    WHERE b.provider_id = p_provider_id
    ORDER BY b.start_at DESC
    LIMIT v_limit
  ) s;

  RETURN jsonb_build_object(
    'bookings', v_list,
    'booking_count', v_total,
    'truncated', v_total > v_limit,
    'summary', jsonb_build_object(
      'captured', jsonb_build_object('net', v_cap_net, 'bookingValue', v_cap_bv),
      'mtd', jsonb_build_object('net', v_mtd_net, 'bookingValue', v_mtd_bv),
      'last7', jsonb_build_object('net', v_l7_net, 'bookingValue', v_l7_bv),
      'upcoming', jsonb_build_object('net', v_up_net, 'bookingValue', v_up_bv),
      'completedCount', v_completed,
      'hasSnapshottedCaptured', v_has_snap_cap,
      'hasUnsnapshottedCaptured', v_has_unsnap_cap,
      'hasSnapshottedUpcoming', v_has_snap_up,
      'hasUnsnapshottedUpcoming', v_has_unsnap_up
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_earnings_bookings(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_earnings_bookings(uuid, integer) TO authenticated, service_role;