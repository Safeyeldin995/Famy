-- Pay after accept (server side of shared canPayBookingNow, src/lib/booking/canPayNow.ts, PR #929).
--
-- Rule, mirrored exactly from canPayBookingNow:
--   open     = booking status is pending or confirmed
--   awaiting = service_mode = 'online' AND status = 'pending' (teacher has not accepted yet)
--   payable  = open AND NOT awaiting
-- In-home bookings: payable while pending or confirmed (unchanged).
--
-- Enforced on every path that starts money for a booking:
--   * tg_guard_payment_writes (customer INSERT of a payment row: cash / InstaPay receipt / Paymob)
--   * customer_apply_wallet_at_checkout (wallet spend)
--   * paymob_reserve_checkout (Paymob intention reservation; the TS server checks first too)
-- Not changed on purpose: paymob_apply_transaction_webhook (an existing intention must still
-- apply), admin / provider review and capture (UPDATE branch), service_role inserts.
-- Production had 0 payments on pending online bookings when this was written.

CREATE OR REPLACE FUNCTION public.booking_payment_block_reason(p_booking_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN b.id IS NULL THEN 'BOOKING_NOT_FOUND'
    WHEN b.service_mode::text = 'online' AND b.status::text = 'pending' THEN 'BOOKING_NOT_PAYABLE_YET'
    WHEN b.status::text NOT IN ('pending', 'confirmed') THEN 'BOOKING_CLOSED'
    ELSE NULL
  END
  FROM (SELECT 1) one
  LEFT JOIN public.bookings b ON b.id = p_booking_id;
$$;

CREATE OR REPLACE FUNCTION public.booking_can_accept_payment(p_booking_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.booking_payment_block_reason(p_booking_id) IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.assert_booking_can_accept_payment(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reason text := public.booking_payment_block_reason(p_booking_id);
BEGIN
  IF v_reason = 'BOOKING_NOT_PAYABLE_YET' THEN
    RAISE EXCEPTION 'BOOKING_NOT_PAYABLE_YET'
      USING ERRCODE = 'P0001', HINT = 'Online lessons are paid after the teacher accepts.';
  ELSIF v_reason = 'BOOKING_NOT_FOUND' THEN
    RAISE EXCEPTION 'Booking not found for this payment.' USING ERRCODE = 'P0002';
  ELSIF v_reason IS NOT NULL THEN
    RAISE EXCEPTION 'BOOKING_CLOSED' USING ERRCODE = '23514';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.booking_payment_block_reason(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_payment_block_reason(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.booking_can_accept_payment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_can_accept_payment(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.assert_booking_can_accept_payment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_booking_can_accept_payment(uuid) TO service_role;

-- Latest body: 20261125140100_audit_money_batch_high.sql
CREATE OR REPLACE FUNCTION public.tg_guard_payment_writes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reviewer boolean;
BEGIN
  IF current_setting('app.ledger_internal_capture', true) = 'on'
     OR current_setting('app.wallet_checkout_adjust', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF auth.role() = 'service_role' OR (v_uid IS NULL AND auth.role() IS NULL) THEN RETURN NEW; END IF;
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.customer_id <> v_uid THEN
      RAISE EXCEPTION 'Only the booking customer can initialize payment.' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.bookings WHERE id = NEW.booking_id FOR UPDATE;
    -- Pay after accept: no new payment on an online lesson the teacher has not accepted.
    PERFORM public.assert_booking_can_accept_payment(NEW.booking_id);
    IF EXISTS (SELECT 1 FROM public.payments WHERE booking_id = NEW.booking_id
               AND status NOT IN ('rejected', 'failed', 'refunded')) THEN
      RAISE EXCEPTION 'A payment already exists for this booking.' USING ERRCODE = '23514';
    END IF;
    NEW.status := CASE WHEN NEW.payment_method_type = 'manual_transfer'
      THEN 'pending_review'::public.payment_status ELSE 'pending'::public.payment_status END;
    NEW.provider_ref := NULL;
    NEW.metadata := '{}'::jsonb;
    NEW.paymob_order_id := NULL;
    NEW.paymob_integration_id := NULL;
    NEW.captured_at := NULL;
    NEW.reviewed_at := NULL;
    NEW.reviewed_by := NULL;
    NEW.rejection_reason := NULL;
    NEW.proof_path := NULL;
    NEW.proof_uploaded_at := NULL;
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  v_reviewer := public.has_role(v_uid, 'admin') OR (
    COALESCE(OLD.payment_method_type, '') = 'cash'
    AND EXISTS (
      SELECT 1 FROM public.bookings b JOIN public.providers p ON p.id = b.provider_id
      WHERE b.id = OLD.booking_id AND p.profile_id = v_uid
    )
  );
  IF OLD.payment_method_type = 'online' OR OLD.payment_method_code = 'paymob' OR OLD.method = 'paymob' THEN
    RAISE EXCEPTION 'Online payments can only be updated by the payment gateway.' USING ERRCODE = '42501';
  END IF;
  IF OLD.customer_id = v_uid AND NOT public.has_role(v_uid, 'admin') THEN
    IF OLD.status <> 'pending_review' OR OLD.payment_method_type <> 'manual_transfer'
       OR (to_jsonb(NEW) - ARRAY['proof_path','proof_uploaded_at','updated_at'])
          IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['proof_path','proof_uploaded_at','updated_at']) THEN
      RAISE EXCEPTION 'Customers may only upload pending payment proof.' USING ERRCODE = '42501';
    END IF;
    IF NEW.proof_path IS NOT NULL AND split_part(NEW.proof_path, '/', 1) <> OLD.booking_id::text THEN
      RAISE EXCEPTION 'Payment proof must belong to this booking.' USING ERRCODE = '42501';
    END IF;
    NEW.proof_uploaded_at := CASE WHEN NEW.proof_path IS NULL THEN NULL ELSE now() END;
  ELSIF v_reviewer THEN
    IF OLD.status NOT IN ('pending', 'pending_review') OR NEW.status NOT IN ('captured', 'rejected')
       OR (to_jsonb(NEW) - ARRAY['status','captured_at','reviewed_at','reviewed_by','rejection_reason','updated_at'])
          IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','captured_at','reviewed_at','reviewed_by','rejection_reason','updated_at']) THEN
      RAISE EXCEPTION 'Invalid manual payment review.' USING ERRCODE = '42501';
    END IF;
    NEW.reviewed_by := v_uid;
    NEW.reviewed_at := now();
    NEW.captured_at := CASE WHEN NEW.status = 'captured' THEN now() ELSE NULL END;
    NEW.rejection_reason := CASE WHEN NEW.status = 'rejected' THEN NEW.rejection_reason ELSE NULL END;
  ELSE
    RAISE EXCEPTION 'Payment update not authorized.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_guard_payment_writes() FROM PUBLIC, anon, authenticated;

-- Latest body: 20261125180000_codex_audit_online_hardening_batch.sql
CREATE OR REPLACE FUNCTION public.customer_apply_wallet_at_checkout(
  p_payment_id uuid,
  p_customer_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pay public.payments%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_due numeric;
  v_available numeric;
  v_spend numeric;
  v_card numeric;
  v_key text;
  v_entry_id uuid;
  v_existing jsonb;
BEGIN
  IF v_uid IS NULL THEN
    IF p_customer_id IS NULL THEN
      RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;
    IF current_setting('role', true) <> 'service_role' THEN
      RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;
    v_uid := p_customer_id;
  END IF;

  IF public.is_admin_account(v_uid) THEN
    RAISE EXCEPTION 'admin_account_restricted' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_pay.customer_id <> v_uid THEN
    RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_pay.status = 'captured' THEN
    RETURN jsonb_build_object(
      'payment_id', v_pay.id,
      'wallet_spent', COALESCE((v_pay.metadata->>'wallet_applied')::numeric, 0),
      'card_amount', 0,
      'paid_via_wallet_only', true
    );
  END IF;
  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Payment is not payable.' USING ERRCODE = '23514';
  END IF;

  v_existing := v_pay.metadata->'wallet_checkout';
  IF jsonb_typeof(v_existing) = 'object' AND (v_existing->>'applied')::boolean IS TRUE THEN
    RETURN v_existing || jsonb_build_object('payment_id', v_pay.id);
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_pay.booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_booking.status::text NOT IN ('pending', 'confirmed') THEN
    RAISE EXCEPTION 'This booking is no longer payable.' USING ERRCODE = '23514';
  END IF;
  -- Pay after accept: no wallet spend on an online lesson the teacher has not accepted.
  -- Adds no lock: the booking row is already locked just above (existing payment -> booking
  -- order, unchanged), so this only reads it.
  PERFORM public.assert_booking_can_accept_payment(v_booking.id);

  PERFORM public.lock_customer_debts(v_uid);
  PERFORM public.lock_customer_wallet(v_uid);

  v_due := COALESCE(
    NULLIF((v_pay.metadata->>'checkout_total')::numeric, 0),
    NULLIF(v_pay.amount, 0),
    COALESCE(v_booking.price_total, 0) + COALESCE(v_booking.carried_fees_amount, 0)
  );
  IF v_due <= 0 THEN
    RAISE EXCEPTION 'Nothing to pay.' USING ERRCODE = '23514';
  END IF;

  SELECT b.available_amount INTO v_available
  FROM public.customer_wallet_balances(v_uid) b;

  v_spend := LEAST(GREATEST(COALESCE(v_available, 0), 0), v_due);
  v_card := GREATEST(v_due - v_spend, 0);

  v_key := 'checkout_spend:' || p_payment_id::text;

  IF v_spend > 0 THEN
    IF v_spend > COALESCE(v_available, 0) + 0.0001 THEN
      RAISE EXCEPTION 'Insufficient wallet balance.' USING ERRCODE = '23514';
    END IF;
    v_entry_id := public.customer_wallet_insert_entry(
      v_uid, 'debit', v_spend, 'checkout_spend', v_booking.id, p_payment_id, NULL, v_key,
      jsonb_build_object('checkout_total', v_due)
    );
    IF v_entry_id IS NULL THEN
      SELECT e.id, e.amount INTO v_entry_id, v_spend
      FROM public.customer_wallet_entries e
      WHERE e.idempotency_key = v_key;
      IF v_entry_id IS NULL THEN
        RAISE EXCEPTION 'Wallet checkout debit could not be recorded.' USING ERRCODE = '23514';
      END IF;
      v_card := GREATEST(v_due - v_spend, 0);
    END IF;
  END IF;

  IF v_card <= 0.01 THEN
    PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
    PERFORM set_config('app.ledger_internal_capture', 'on', true);
    UPDATE public.payments
    SET status = 'captured',
        captured_at = now(),
        amount = v_due,
        metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
          'wallet_checkout',
          jsonb_build_object(
            'applied', true,
            'checkout_total', v_due,
            'wallet_spent', v_spend,
            'card_amount', 0,
            'paid_via_wallet_only', true
          ),
          'wallet_applied', v_spend,
          'checkout_total', v_due
        )
    WHERE id = p_payment_id;
    PERFORM set_config('app.ledger_internal_capture', 'off', true);
    PERFORM set_config('app.wallet_checkout_adjust', 'off', true);
    RETURN jsonb_build_object(
      'payment_id', p_payment_id,
      'wallet_spent', v_spend,
      'card_amount', 0,
      'paid_via_wallet_only', true
    );
  END IF;

  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  UPDATE public.payments
  SET amount = round(v_card, 2),
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'wallet_checkout',
        jsonb_build_object(
          'applied', true,
          'checkout_total', v_due,
          'wallet_spent', v_spend,
          'card_amount', round(v_card, 2),
          'paid_via_wallet_only', false
        ),
        'wallet_applied', v_spend,
        'checkout_total', v_due
      )
  WHERE id = p_payment_id;
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  RETURN jsonb_build_object(
    'payment_id', p_payment_id,
    'wallet_spent', v_spend,
    'card_amount', round(v_card, 2),
    'paid_via_wallet_only', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.customer_apply_wallet_at_checkout(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_apply_wallet_at_checkout(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.customer_apply_wallet_at_checkout(uuid, uuid) TO service_role;

-- Latest body: 20261125140300_audit_security_money_batch.sql
CREATE OR REPLACE FUNCTION public.paymob_reserve_checkout(
  p_payment_id uuid,
  p_channel text DEFAULT 'card'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_metadata jsonb;
  v_checkout_url text;
  v_intention_id text;
  v_reserved_at timestamptz;
  v_channel text;
BEGIN
  v_channel := COALESCE(NULLIF(trim(p_channel), ''), 'card');
  IF v_channel NOT IN ('card', 'apple_pay', 'google_pay') THEN
    RAISE EXCEPTION 'Invalid Paymob checkout channel.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found for Paymob checkout' USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(v_payment.payment_method_code, '') <> 'paymob'
     OR COALESCE(v_payment.payment_method_type, '') <> 'online' THEN
    RAISE EXCEPTION 'Payment is not a Paymob online payment' USING ERRCODE = '42501';
  END IF;

  IF v_payment.status = 'captured' THEN
    RAISE EXCEPTION 'This payment is already completed.' USING ERRCODE = '42501';
  END IF;
  IF v_payment.status = 'rejected' THEN
    RAISE EXCEPTION 'This payment was rejected. Start a new booking payment if needed.' USING ERRCODE = '42501';
  END IF;
  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'Payment is not pending checkout' USING ERRCODE = '42501';
  END IF;
  -- Pay after accept: no Paymob checkout on an online lesson the teacher has not accepted.
  -- Read-only check, no booking lock on purpose: this function already holds the payment
  -- row lock, and cancel / accept lock the booking first and then its payments. Taking a
  -- booking lock here (even FOR SHARE, which conflicts with their UPDATE) would invert that
  -- order and could deadlock. A booking that changes right after this check is still safe:
  -- the webhook already handles a booking cancelled after checkout (wallet credit).
  PERFORM public.assert_booking_can_accept_payment(v_payment.booking_id);

  v_metadata := COALESCE(v_payment.metadata, '{}'::jsonb);

  SELECT NULLIF(c.checkout_url, ''), NULLIF(c.intention_id, '')
  INTO v_checkout_url, v_intention_id
  FROM public.payment_paymob_checkout c
  WHERE c.payment_id = p_payment_id;

  -- One-release fallback for checkouts stored in metadata before this table existed.
  IF v_checkout_url IS NULL THEN
    v_checkout_url := NULLIF(v_metadata->>'paymob_checkout_url', '');
  END IF;
  IF v_intention_id IS NULL THEN
    v_intention_id := COALESCE(
      NULLIF(v_metadata->>'paymob_intention_id', ''),
      NULLIF(v_payment.provider_ref, '')
    );
  END IF;

  IF v_checkout_url IS NOT NULL AND v_intention_id IS NOT NULL THEN
    IF v_payment.paymob_order_id IS NULL OR v_payment.paymob_integration_id IS NULL THEN
      RAISE EXCEPTION 'Existing Paymob checkout requires trusted order reconciliation.' USING ERRCODE = '23514';
    END IF;
    RETURN jsonb_build_object(
      'reused', true,
      'checkout_url', v_checkout_url,
      'payment_id', p_payment_id,
      'channel', COALESCE(NULLIF(v_metadata->>'channel', ''), v_channel)
    );
  END IF;

  v_reserved_at := NULLIF(v_metadata->>'paymob_checkout_reserved_at', '')::timestamptz;
  IF (v_metadata ? 'paymob_checkout_reservation')
     AND v_reserved_at IS NOT NULL
     AND v_reserved_at > now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'Paymob checkout is already in progress for this payment' USING ERRCODE = '55000';
  END IF;

  UPDATE public.payments
  SET metadata = v_metadata || jsonb_build_object(
    'paymob_checkout_reservation', gen_random_uuid()::text,
    'paymob_checkout_reserved_at', to_jsonb(now())#>>'{}',
    'channel', v_channel,
    'paymob_checkout_channel', v_channel
  )
  WHERE id = p_payment_id;

  RETURN jsonb_build_object(
    'reused', false,
    'payment_id', p_payment_id,
    'channel', v_channel
  );
END;
$$;

REVOKE ALL ON FUNCTION public.paymob_reserve_checkout(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paymob_reserve_checkout(uuid, text) TO service_role;
