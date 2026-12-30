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
  p public.payments%ROWTYPE;
  v_net_captured numeric;
  v_ledger_debits numeric;
  v_earned_net numeric;
  v_snapshotted boolean;
  v_booking_value numeric;
  v_capture_day date;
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
    SELECT
      b.*,
      (
        SELECT COALESCE(SUM(e.amount), 0)
        FROM public.provider_ledger_entries e
        WHERE e.booking_id = b.id
          AND e.direction = 'debit'
          AND e.kind = 'adjustment'
          AND e.note LIKE 'lesson_report_upheld:%'
      ) AS lesson_ledger_debits
    FROM public.bookings b
    WHERE b.provider_id = p_provider_id
    ORDER BY b.start_at DESC
  LOOP
    v_ledger_debits := COALESCE(r.lesson_ledger_debits, 0);
    v_snapshotted := r.price_provider_net IS NOT NULL;
    v_booking_value := COALESCE(r.price_subtotal, 0) + COALESCE(r.price_extras_total, 0) + COALESCE(r.price_travel_fee, 0);
    v_earned_net := GREATEST(0, COALESCE(r.price_provider_net, 0) - v_ledger_debits);

    SELECT * INTO p FROM public.provider_booking_funding_payment(r.id);
    v_net_captured := NULL;
    IF FOUND AND p.status IN ('captured', 'partially_refunded') THEN
      v_net_captured := p.amount - COALESCE((p.metadata->'refund'->>'amount_refunded')::numeric, 0);
    END IF;

    IF FOUND AND p.status IN ('captured', 'partially_refunded') AND COALESCE(v_net_captured, 0) > 0 THEN
      v_capture_day := (timezone('Africa/Cairo', COALESCE(p.captured_at, r.start_at)))::date;
      IF v_snapshotted THEN
        v_cap_net := v_cap_net + v_earned_net;
        IF v_earned_net > 0.005 THEN v_has_snap_cap := true; END IF;
        IF to_char(v_capture_day, 'YYYY-MM') = v_now_cairo_ym THEN
          v_mtd_net := v_mtd_net + v_earned_net;
        END IF;
        IF v_capture_day >= v_last7_from THEN
          v_l7_net := v_l7_net + v_earned_net;
        END IF;
        IF r.status = 'completed' AND v_earned_net > 0.005 THEN
          v_completed := v_completed + 1;
        END IF;
      ELSE
        v_cap_bv := v_cap_bv + v_booking_value;
        v_has_unsnap_cap := true;
        IF to_char(v_capture_day, 'YYYY-MM') = v_now_cairo_ym THEN
          v_mtd_bv := v_mtd_bv + v_booking_value;
        END IF;
        IF v_capture_day >= v_last7_from THEN
          v_l7_bv := v_l7_bv + v_booking_value;
        END IF;
        IF r.status = 'completed' AND v_booking_value > 0.005 THEN
          v_completed := v_completed + 1;
        END IF;
      END IF;
    ELSIF r.status IN ('confirmed', 'in_progress', 'pending') THEN
      IF v_snapshotted THEN
        v_up_net := v_up_net + COALESCE(r.price_provider_net, 0);
        v_has_snap_up := true;
      ELSE
        v_up_bv := v_up_bv + v_booking_value;
        v_has_unsnap_up := true;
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
      'provider_ledger_debits', (
        SELECT COALESCE(SUM(e.amount), 0)
        FROM public.provider_ledger_entries e
        WHERE e.booking_id = b.id
          AND e.direction = 'debit'
          AND e.kind = 'adjustment'
          AND e.note LIKE 'lesson_report_upheld:%'
      ),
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