-- In-home customer cancel inside the free window: refund to the wallet
-- automatically, the same way online bookings already work (Product Owner
-- decision). Applies only when the in-home payment was paid fully or partly
-- from the Famy wallet. The whole amount Famy still holds for the payment
-- (wallet part and card part) goes back to the wallet, exactly like online.
-- Same entry reason (customer_cancelled_refund), same idempotency key
-- (customer_cancelled:<booking id>), same payment metadata
-- (refund_settled_via_wallet), so admin_payment_situation shows 'refunded'
-- and admin_record_payment_refund refuses a second refund.
-- Late in-home cancels (fee > 0), card-only in-home payments, and provider or
-- admin cancels keep their current behaviour.
--
-- Re-derived from the latest definitions on main:
--   cancel_booking ............................. 20261126130100_audit_money_batch_a
--   credit_customer_wallet_customer_cancelled .. 20261127031500_admin_audit_fixes

CREATE OR REPLACE FUNCTION public.cancel_booking(p_booking_id uuid, p_reason_id uuid, p_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_booking RECORD;
  v_reason RECORD;
  v_role text;
  v_fee numeric := 0;
  v_cancellation_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;

  IF v_booking.customer_id = v_uid THEN
    v_role := 'customer';
  ELSIF EXISTS (SELECT 1 FROM public.providers p WHERE p.id = v_booking.provider_id AND p.profile_id = v_uid) THEN
    v_role := 'provider';
  ELSIF public.has_role(v_uid, 'admin') THEN
    v_role := 'admin';
  ELSE
    RAISE EXCEPTION 'You are not authorized to cancel this booking.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    v_booking.status IN ('pending', 'confirmed')
    OR (v_role = 'customer' AND v_booking.status IN ('on_the_way', 'arrived'))
  ) THEN
    RAISE EXCEPTION 'This booking has already progressed and can no longer be cancelled this way. Please use support, no-show, or dispute options instead.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_reason FROM public.cancellation_reasons WHERE id = p_reason_id;
  IF NOT FOUND OR NOT v_reason.is_active THEN
    RAISE EXCEPTION 'Selected cancellation reason is not available.' USING ERRCODE = '23514';
  END IF;
  IF v_reason.actor_type NOT IN (v_role, 'any') THEN
    RAISE EXCEPTION 'Selected cancellation reason is not available for your role.' USING ERRCODE = '23514';
  END IF;
  IF NOT (v_booking.status = ANY(v_reason.applicable_statuses)) THEN
    RAISE EXCEPTION 'Selected cancellation reason does not apply to this booking''s current status.' USING ERRCODE = '23514';
  END IF;
  IF v_reason.requires_note AND (p_note IS NULL OR btrim(p_note) = '') THEN
    RAISE EXCEPTION 'A note is required for this cancellation reason.' USING ERRCODE = '23514';
  END IF;

  IF v_role = 'customer' THEN
    v_fee := public.booking_cancellation_fee(p_booking_id);
  END IF;

  PERFORM set_config('app.cancellation_in_progress', 'on', true);
  UPDATE public.bookings SET status = 'cancelled' WHERE id = p_booking_id;

  INSERT INTO public.booking_cancellations (
    booking_id, previous_status, cancelled_by_user_id, cancelled_by_role,
    reason_id, reason_code, reason_name_en, reason_name_ar, note, cancellation_fee
  ) VALUES (
    p_booking_id, v_booking.status, v_uid, v_role,
    v_reason.id, v_reason.code, v_reason.name_en, v_reason.name_ar, NULLIF(btrim(p_note), ''), v_fee
  ) RETURNING id INTO v_cancellation_id;

  IF NOT public.booking_money_held(p_booking_id) THEN
    -- #516: nothing is held yet, so any wallet amount reserved for this
    -- booking's checkout goes back to the customer, whoever cancels.
    PERFORM public.restore_customer_wallet_checkout_debit(p_booking_id);
  ELSIF v_role = 'provider' THEN
    PERFORM public.credit_customer_wallet_provider_cancelled(p_booking_id);
  ELSIF v_role = 'customer' AND (
    COALESCE(v_booking.service_mode, 'in_person') = 'online'
    -- In-home: only a free cancellation (no fee) goes back to the wallet
    -- automatically. A late in-home cancel stays on the admin refund path.
    OR v_fee = 0
  ) THEN
    PERFORM public.credit_customer_wallet_customer_cancelled(p_booking_id);
  END IF;

  RETURN v_cancellation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_booking(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_booking(uuid, uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.credit_customer_wallet_customer_cancelled(p_booking_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_fee numeric;
  v_credit numeric;
  v_funded numeric;
  v_carried numeric;
  v_method text;
  v_entry_id uuid;
  v_online boolean;
  v_cancel RECORD;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_online := COALESCE(v_booking.service_mode, 'in_person') = 'online';

  -- Defense in depth (#443): only a booking the customer actually cancelled can be
  -- refunded to the wallet. cancel_booking() sets the status and records the
  -- cancellation before calling this function.
  SELECT c.cancelled_by_role, c.cancellation_fee INTO v_cancel
  FROM public.booking_cancellations c
  WHERE c.booking_id = p_booking_id
  ORDER BY c.cancelled_at DESC
  LIMIT 1;
  IF v_booking.status::text <> 'cancelled' OR COALESCE(v_cancel.cancelled_by_role, '') <> 'customer' THEN
    RETURN NULL;
  END IF;

  -- In-home bookings: only a free cancellation (no fee recorded) is refunded
  -- to the wallet automatically. A late in-home cancel keeps the admin path.
  IF NOT v_online AND COALESCE(v_cancel.cancellation_fee, 0) <> 0 THEN
    RETURN NULL;
  END IF;

  PERFORM public.lock_customer_debts(v_booking.customer_id);
  PERFORM public.lock_customer_wallet(v_booking.customer_id);

  IF NOT public.booking_money_held(p_booking_id) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_pay
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND status = 'captured'
    AND COALESCE(payment_method_type, '') IN ('online', 'manual_transfer')
  ORDER BY captured_at DESC NULLS LAST, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- In-home bookings: only a payment the customer paid fully or partly from
  -- the Famy wallet is refunded automatically. Card-only in-home payments
  -- keep the admin refund path.
  IF NOT v_online AND NOT (
    jsonb_typeof(v_pay.metadata->'wallet_checkout') = 'object'
    AND COALESCE((v_pay.metadata->'wallet_checkout'->>'applied')::boolean, false)
    AND COALESCE(NULLIF(v_pay.metadata->'wallet_checkout'->>'wallet_spent', '')::numeric, 0) > 0
  ) THEN
    RETURN NULL;
  END IF;

  -- #550: a card refund of unknown amount: the admin refunds once it is checked.
  IF public.payment_gateway_refund_unknown(v_pay) THEN
    RETURN NULL;
  END IF;

  v_method := COALESCE(v_pay.payment_method_code, v_pay.payment_method_type);
  -- #550: what Famy still holds after any refund Paymob made to the card.
  v_funded := public.payment_held_after_card_refund(v_pay);
  v_carried := LEAST(public.settle_carried_fees(v_booking.id, v_method, NULL), v_funded);

  v_fee := LEAST(public.booking_cancellation_fee(p_booking_id), v_funded - v_carried);
  IF EXISTS (SELECT 1 FROM public.customer_debts d WHERE d.booking_id = p_booking_id AND d.status = 'paid') THEN
    v_fee := 0;
  ELSIF EXISTS (
    SELECT 1 FROM public.customer_debts d
    JOIN public.bookings cb ON cb.id = d.carried_booking_id
    WHERE d.booking_id = p_booking_id AND d.status = 'open'
      AND cb.status::text NOT IN ('cancelled', 'no_show', 'completed')
  ) THEN
    v_fee := 0;
  ELSE
    UPDATE public.customer_debts
    SET status = 'waived', resolved_at = now(), resolved_by = NULL,
        resolution_note = 'Deducted from the wallet cancellation refund'
    WHERE booking_id = p_booking_id AND status = 'open';
  END IF;

  v_credit := GREATEST(v_funded - v_fee - v_carried, 0);

  IF v_credit > 0 THEN
    v_entry_id := public.customer_wallet_insert_entry(
      v_booking.customer_id,
      'credit',
      v_credit,
      'customer_cancelled_refund',
      p_booking_id,
      v_pay.id,
      NULL,
      'customer_cancelled:' || p_booking_id::text,
      jsonb_build_object(
        'cancellation_fee', v_fee,
        'funded_total', v_funded,
        'carried_fees', v_carried
      )
    );

    IF v_entry_id IS NOT NULL THEN
      PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
      UPDATE public.payments
      SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'refund_settled_via_wallet', true,
        'refund_settled_at', now(),
        'wallet_refund_portion', v_credit,
        'cancellation_fee', v_fee,
        'carried_fees_settled', v_carried
      )
      WHERE id = v_pay.id;
      PERFORM set_config('app.wallet_checkout_adjust', 'off', true);
    END IF;
  END IF;

  IF v_fee > 0 THEN
    PERFORM public.ledger_insert_entry(
      v_booking.provider_id,
      v_booking.id,
      'cancellation_fee_provider_share',
      'credit',
      v_fee,
      v_method,
      NULL,
      NULL,
      NULL
    );
  END IF;

  RETURN v_entry_id;
END;
$$;
REVOKE ALL ON FUNCTION public.credit_customer_wallet_customer_cancelled(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_customer_wallet_customer_cancelled(uuid) TO service_role;

