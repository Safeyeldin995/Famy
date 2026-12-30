-- Provider earnings page: booking rows with redacted payment summary (#1102).
-- Providers cannot read public.payments; this RPC mirrors provider_booking_payment
-- selection rules without customer secrets.
--
-- Rollback notes:
--   DROP FUNCTION public.provider_earnings_bookings(uuid, integer);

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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_provider_id IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM public.providers pr
       WHERE pr.id = p_provider_id
         AND pr.profile_id = v_uid
     ) THEN
    RAISE EXCEPTION 'Provider not found.' USING ERRCODE = 'P0002';
  END IF;

  RETURN COALESCE(
    (
      SELECT jsonb_agg(s.row_data ORDER BY (s.row_data->>'start_at') DESC)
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
          'payment', (
            SELECT jsonb_build_object(
              'status', p.status,
              'amount', p.amount,
              'captured_at', p.captured_at,
              'net_captured', CASE
                WHEN p.status IN ('captured', 'partially_refunded') THEN
                  p.amount
                  - COALESCE((p.metadata->'refund'->>'amount_refunded')::numeric, 0)
                ELSE NULL
              END
            )
            FROM public.payments p
            WHERE p.booking_id = b.id
            ORDER BY
              (
                p.status IN ('captured', 'partially_refunded')
                AND COALESCE((p.metadata->>'excluded_from_booking_funding')::boolean, false) = false
              ) DESC,
              p.created_at DESC,
              p.id DESC
            LIMIT 1
          )
        ) AS row_data
        FROM public.bookings b
        WHERE b.provider_id = p_provider_id
        ORDER BY b.start_at DESC
        LIMIT v_limit
      ) s
    ),
    '[]'::jsonb
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_earnings_bookings(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_earnings_bookings(uuid, integer) TO authenticated, service_role;