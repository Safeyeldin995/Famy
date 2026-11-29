-- Final audit round 1: money and security fixes (#597, #598, #599, #600) and
-- lesson report auto-translation.
--
-- Every function below is re-derived from its latest definition on main
-- (Production on 29 Nov). Changes are marked with the issue number.

-- ===========================================================================
-- #597: a student can no longer unlink their own parent
-- ===========================================================================
-- The student's claim no longer returns the "not my child" token. The server
-- reads it with the service role and puts it only in the parent's email.
CREATE OR REPLACE FUNCTION public.claim_parent_guardian_email_send(p_link_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_link public.student_parent_links%ROWTYPE;
  v_student_name text;
  v_student_count integer;
  v_email_count integer;
  v_send_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_link_id IS NULL THEN
    SELECT * INTO v_link
    FROM public.student_parent_links
    WHERE student_id = v_uid AND status IN ('notified', 'linked', 'flagged_not_my_child')
    ORDER BY requested_at DESC
    LIMIT 1
    FOR UPDATE;
  ELSE
    SELECT * INTO v_link
    FROM public.student_parent_links
    WHERE id = p_link_id AND student_id = v_uid
    FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Guardian link not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*)::integer INTO v_student_count
  FROM public.parent_guardian_email_sends
  WHERE student_id = v_uid AND sent_at > now() - interval '24 hours';
  IF v_student_count >= 3 THEN
    RAISE EXCEPTION 'parent_guardian_email_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::integer INTO v_email_count
  FROM public.parent_guardian_email_sends
  WHERE lower(parent_email) = lower(v_link.parent_email)
    AND sent_at > now() - interval '24 hours';
  IF v_email_count >= 3 THEN
    RAISE EXCEPTION 'parent_guardian_email_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.parent_guardian_email_sends
    WHERE link_id = v_link.id AND sent_at > now() - interval '1 hour'
  ) THEN
    SELECT COALESCE(full_name, '') INTO v_student_name FROM public.profiles WHERE id = v_uid;
    -- #597: no flag_token for the student.
    RETURN jsonb_build_object(
      'deduplicated', true,
      'link_id', v_link.id,
      'parent_email', v_link.parent_email,
      'student_name', v_student_name
    );
  END IF;

  INSERT INTO public.parent_guardian_email_sends (student_id, parent_email, link_id)
  VALUES (v_uid, v_link.parent_email, v_link.id)
  RETURNING id INTO v_send_id;

  SELECT COALESCE(full_name, '') INTO v_student_name FROM public.profiles WHERE id = v_uid;
  -- #597: no flag_token for the student.
  RETURN jsonb_build_object(
    'deduplicated', false,
    'send_id', v_send_id,
    'link_id', v_link.id,
    'parent_email', v_link.parent_email,
    'student_name', v_student_name
  );
END;
$$;
REVOKE ALL ON FUNCTION public.claim_parent_guardian_email_send(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_parent_guardian_email_send(uuid) TO authenticated, service_role;

-- Tokens already handed to students before this fix stop working.
UPDATE public.student_parent_links SET flag_token = gen_random_uuid();

-- A token works only for a link whose parent was actually emailed in the last
-- 30 days, so it can only come from the parent's inbox.
CREATE OR REPLACE FUNCTION public.flag_parent_link_by_token(p_flag_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.student_parent_links%ROWTYPE;
BEGIN
  IF p_flag_token IS NULL THEN
    RAISE EXCEPTION 'Invalid token.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_link FROM public.student_parent_links WHERE flag_token = p_flag_token FOR UPDATE;
  IF NOT FOUND OR v_link.status NOT IN ('notified', 'linked') THEN
    RAISE EXCEPTION 'Link not found.' USING ERRCODE = 'P0002';
  END IF;
  -- #597: same error as an unknown token, so it reveals nothing.
  IF NOT EXISTS (
    SELECT 1 FROM public.parent_guardian_email_sends s
    WHERE s.link_id = v_link.id
      AND s.sent_at > now() - interval '30 days'
  ) THEN
    RAISE EXCEPTION 'Link not found.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.student_parent_links
  SET status = 'flagged_not_my_child', decided_at = now()
  WHERE id = v_link.id;
  RETURN jsonb_build_object('link_id', v_link.id, 'status', 'flagged_not_my_child');
END;
$$;
REVOKE ALL ON FUNCTION public.flag_parent_link_by_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.flag_parent_link_by_token(uuid) TO anon, authenticated, service_role;

-- ===========================================================================
-- #598: a card refund after a wallet refund is taken back from the wallet
-- ===========================================================================
ALTER TABLE public.customer_wallet_entries DROP CONSTRAINT IF EXISTS customer_wallet_entries_reason_check;
ALTER TABLE public.customer_wallet_entries
  ADD CONSTRAINT customer_wallet_entries_reason_check
  CHECK (reason = ANY (ARRAY[
    'provider_cancelled',
    'customer_cancelled_refund',
    'admin_credit',
    'admin_debit',
    'checkout_spend',
    'checkout_release',
    'paymob_superseded_capture',
    'forfeited_on_deletion',
    'online_no_show_refund',
    'admin_lesson_refund',
    'first_lesson_guarantee',
    'first_lesson_guarantee_reversal',
    'card_refund_overpay_recovery'
  ]));

-- What a booking's customer got back, from both sides:
--   funded           what the card/InstaPay checkouts paid (wallet part included)
--   gateway          what Paymob returned to the card
--   wallet_refunded  every refund to the wallet for this booking (automatic,
--                    admin, guarantee), minus guarantee reversals
--   recovered        what was already taken back for paying twice
--   waived           what the admin decided not to take back
-- outstanding = (gateway + wallet_refunded - funded) - recovered - waived.
CREATE OR REPLACE FUNCTION public.booking_card_overpay_state(p_booking_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH pays AS (
    SELECT p.*
    FROM public.payments p
    WHERE p.booking_id = p_booking_id
      AND p.status::text IN ('captured', 'partially_refunded', 'refunded')
      AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
  ),
  -- A late capture on a superseded attempt was already given back in full to
  -- the wallet (paymob_superseded_capture) and does not fund the booking. Any
  -- card refund on it is paid twice, so it is measured on its own.
  money AS (
    SELECT
      COALESCE(sum(public.payment_checkout_funded_total(p)) FILTER (WHERE NOT COALESCE((p.metadata->>'excluded_from_booking_funding')::boolean, false)), 0) AS funded,
      COALESCE(sum(public.payment_gateway_refunded_total(p)) FILTER (WHERE NOT COALESCE((p.metadata->>'excluded_from_booking_funding')::boolean, false)), 0) AS gateway,
      COALESCE(sum(GREATEST(
        public.payment_gateway_refunded_total(p)
        + COALESCE((
            SELECT sum(e.amount)
            FROM public.customer_wallet_entries e
            WHERE e.payment_id = p.id
              AND e.direction = 'credit'
              AND e.reason = 'paymob_superseded_capture'
          ), 0)
        - public.payment_checkout_funded_total(p),
        0
      )) FILTER (WHERE COALESCE((p.metadata->>'excluded_from_booking_funding')::boolean, false)), 0) AS superseded_over,
      COALESCE(sum(COALESCE(NULLIF(p.metadata->>'card_overpay_waived_total', '')::numeric, 0)), 0) AS waived
    FROM pays p
  ),
  wallet AS (
    SELECT
      COALESCE(sum(e.amount) FILTER (
        WHERE e.direction = 'credit'
          AND e.reason IN (
            'provider_cancelled', 'customer_cancelled_refund', 'online_no_show_refund',
            'admin_lesson_refund', 'first_lesson_guarantee'
          )
      ), 0)
      - COALESCE(sum(e.amount) FILTER (
        WHERE e.direction = 'debit' AND e.reason = 'first_lesson_guarantee_reversal'
      ), 0) AS refunded,
      COALESCE(sum(e.amount) FILTER (
        WHERE e.direction = 'debit' AND e.reason = 'card_refund_overpay_recovery'
      ), 0) AS recovered
    FROM public.customer_wallet_entries e
    WHERE e.booking_id = p_booking_id
  )
  SELECT jsonb_build_object(
    'funded', m.funded,
    'gateway', m.gateway,
    'wallet_refunded', w.refunded,
    'recovered', w.recovered,
    'waived', m.waived,
    'superseded_overpaid', m.superseded_over,
    'overpaid', GREATEST(m.gateway + w.refunded - m.funded, 0) + m.superseded_over,
    'outstanding', round(GREATEST(GREATEST(m.gateway + w.refunded - m.funded, 0) + m.superseded_over - w.recovered - m.waived, 0), 2)
  )
  FROM money m, wallet w;
$$;
REVOKE ALL ON FUNCTION public.booking_card_overpay_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_card_overpay_state(uuid) TO service_role;

-- Takes back what the customer got twice, from what the wallet holds (never
-- below zero). The rest stays on the payment as "outstanding" and keeps the
-- Paymob flag open in «مشاكل». The caller holds the debts and wallet locks or
-- takes them here (same order as every wallet path: debts, wallet, payment).
CREATE OR REPLACE FUNCTION public.recover_card_refund_overpay(
  p_payment_id uuid,
  p_idempotency_key text,
  p_admin_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pay public.payments%ROWTYPE;
  v_customer uuid;
  v_state jsonb;
  v_out numeric;
  v_balance numeric;
  v_take numeric := 0;
  v_left numeric;
  v_entry_id uuid;
  v_existing numeric;
  v_amount_txt text;
BEGIN
  IF NULLIF(btrim(COALESCE(p_idempotency_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'An idempotency key is required.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id;
  IF NOT FOUND OR v_pay.booking_id IS NULL THEN
    RETURN jsonb_build_object('recovered', 0, 'outstanding', 0);
  END IF;
  SELECT b.customer_id INTO v_customer FROM public.bookings b WHERE b.id = v_pay.booking_id;
  IF v_customer IS NULL THEN
    RETURN jsonb_build_object('recovered', 0, 'outstanding', 0);
  END IF;

  PERFORM public.lock_customer_debts(v_customer);
  PERFORM public.lock_customer_wallet(v_customer);

  -- A replayed key: report what that call already took.
  SELECT e.amount INTO v_existing
  FROM public.customer_wallet_entries e
  WHERE e.idempotency_key = btrim(p_idempotency_key);
  IF FOUND THEN
    v_state := public.booking_card_overpay_state(v_pay.booking_id);
    RETURN jsonb_build_object(
      'recovered', v_existing,
      'outstanding', (v_state->>'outstanding')::numeric,
      'replayed', true
    );
  END IF;

  v_state := public.booking_card_overpay_state(v_pay.booking_id);
  v_out := COALESCE((v_state->>'outstanding')::numeric, 0);

  IF v_out > 0 THEN
    v_balance := public.customer_wallet_balance_internal(v_customer);
    v_take := round(LEAST(v_out, GREATEST(v_balance, 0)), 2);
    IF v_take > 0 THEN
      v_entry_id := public.customer_wallet_insert_entry(
        v_customer,
        'debit',
        v_take,
        'card_refund_overpay_recovery',
        v_pay.booking_id,
        v_pay.id,
        p_admin_id,
        btrim(p_idempotency_key),
        jsonb_build_object(
          'note', 'استرجاع: اترد على الكارت كمان',
          'admin_reason', 'استرجاع: اترد على الكارت كمان',
          'overpaid', (v_state->>'overpaid')::numeric
        )
      );
    END IF;
  END IF;
  v_left := round(GREATEST(v_out - v_take, 0), 2);

  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  UPDATE public.payments
  SET metadata = (
      COALESCE(metadata, '{}'::jsonb)
      - CASE WHEN v_left > 0 THEN '' ELSE 'card_overpay_outstanding_since' END
    ) || jsonb_build_object(
      'card_overpay_outstanding', v_left,
      'card_overpay_checked_at', now()
    ) || CASE
      WHEN v_left > 0 THEN jsonb_build_object(
        'card_overpay_outstanding_since',
        COALESCE(metadata->'card_overpay_outstanding_since', to_jsonb(now()))
      )
      ELSE '{}'::jsonb
    END
  WHERE id = v_pay.id;
  PERFORM set_config('app.ledger_internal_capture', 'off', true);
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  IF v_take > 0 THEN
    v_amount_txt := trim(to_char(v_take, 'FM999999990.##'));
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_customer,
      'wallet_card_refund_overpay',
      'booking',
      'Wallet update',
      v_amount_txt || ' EGP was taken from your wallet because the same lesson was also refunded to your card.',
      'Wallet update',
      'تعديل في المحفظة',
      v_amount_txt || ' EGP was taken from your wallet because the same lesson was also refunded to your card.',
      'اتخصم ' || v_amount_txt || ' ج.م من محفظتك لأن فلوس الحصة دي رجعتلك على الكارت كمان',
      jsonb_build_object('wallet_entry_id', v_entry_id, 'amount', v_take, 'booking_id', v_pay.booking_id),
      '/wallet',
      v_pay.booking_id
    );
  END IF;

  RETURN jsonb_build_object('recovered', v_take, 'outstanding', v_left, 'replayed', false);
END;
$$;
REVOKE ALL ON FUNCTION public.recover_card_refund_overpay(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_card_refund_overpay(uuid, text, uuid) TO service_role;

-- Paymob refund webhook. Re-derived from 20261127031500_admin_audit_fixes.sql.
-- #598: takes the customer's debt and wallet locks before the payment row
-- (same order as every wallet path), and after recording the card refund takes
-- back from the wallet whatever was now refunded twice.
CREATE OR REPLACE FUNCTION public.paymob_apply_refund_webhook(
  p_paymob_transaction_id bigint,
  p_order_id bigint,
  p_amount_cents bigint,
  p_is_voided boolean,
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_refund_kind text DEFAULT NULL::text,
  p_cumulative_amount_cents bigint DEFAULT NULL::bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_event public.paymob_webhook_events%ROWTYPE;
  v_status public.payment_status;
  v_reuse_capture boolean := false;
  v_meta jsonb;
  v_refunds jsonb;
  v_total_cents bigint;
  v_tx_sum bigint;
  v_cumulative bigint;
  v_prev_cumulative bigint;
  v_amount_unknown boolean := false;
  v_clear_unknown boolean := false;
  v_tx_key text := p_paymob_transaction_id::text;
  v_kind text := COALESCE(p_refund_kind, 'legacy');
  v_customer uuid;
  v_recovery jsonb;
BEGIN
  IF p_paymob_transaction_id IS NULL OR p_paymob_transaction_id <= 0
     OR p_order_id IS NULL OR p_order_id <= 0 THEN
    RAISE EXCEPTION 'Invalid Paymob refund.' USING ERRCODE = '22023';
  END IF;
  IF v_kind NOT IN ('legacy', 'transaction', 'cumulative') THEN
    RAISE EXCEPTION 'Invalid Paymob refund kind.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(p_paymob_transaction_id);

  SELECT * INTO v_event
  FROM public.paymob_webhook_events
  WHERE paymob_transaction_id = p_paymob_transaction_id;
  IF FOUND THEN
    IF v_event.outcome = 'refunded' AND v_kind <> 'cumulative' THEN
      RETURN jsonb_build_object('duplicate', true, 'payment_id', v_event.payment_id);
    END IF;
    IF v_event.outcome IN ('captured', 'refunded') THEN
      v_reuse_capture := v_event.outcome = 'captured';
    ELSIF v_event.outcome <> 'pending' THEN
      RETURN jsonb_build_object('duplicate', true, 'payment_id', v_event.payment_id);
    END IF;
  END IF;

  -- #598: debts and wallet locks first, then the payment row.
  SELECT b.customer_id INTO v_customer
  FROM public.payments p
  JOIN public.bookings b ON b.id = p.booking_id
  WHERE p.paymob_order_id = p_order_id
  LIMIT 1;
  IF v_customer IS NOT NULL THEN
    PERFORM public.lock_customer_debts(v_customer);
    PERFORM public.lock_customer_wallet(v_customer);
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE paymob_order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN public.paymob_record_unmapped_capture(
      p_paymob_transaction_id,
      p_order_id,
      NULL,
      NULL,
      p_amount_cents,
      NULL,
      COALESCE(p_metadata, '{}'::jsonb)
        || jsonb_build_object(
          'gateway_refund_voided', COALESCE(p_is_voided, false),
          'gateway_refund_kind', v_kind
        )
    );
  END IF;

  v_refunds := COALESCE(v_payment.metadata->'gateway_refunds', '{}'::jsonb);
  -- A refund recorded before #537 kept only one amount: keep it in the sum.
  IF v_refunds = '{}'::jsonb
     AND NULLIF(v_payment.metadata->>'gateway_refund_amount_cents', '') IS NOT NULL THEN
    v_refunds := jsonb_build_object(
      'legacy',
      (v_payment.metadata->>'gateway_refund_amount_cents')::bigint
    );
  END IF;
  v_prev_cumulative := NULLIF(v_refunds->>'cumulative', '')::bigint;

  IF v_kind = 'cumulative' THEN
    v_cumulative := CASE
      WHEN p_cumulative_amount_cents IS NOT NULL AND p_cumulative_amount_cents > 0
        THEN p_cumulative_amount_cents
      WHEN COALESCE(p_is_voided, false) THEN p_amount_cents
      ELSE NULL
    END;
    IF v_cumulative IS NULL THEN
      v_amount_unknown := true;
      -- Same signal again with no amount: nothing new to record.
      IF COALESCE(v_payment.metadata->>'gateway_refund_recorded_at', '') <> '' THEN
        RETURN jsonb_build_object('duplicate', true, 'payment_id', v_payment.id);
      END IF;
    ELSE
      IF v_prev_cumulative IS NOT NULL AND v_cumulative <= v_prev_cumulative THEN
        RETURN jsonb_build_object('duplicate', true, 'payment_id', v_payment.id);
      END IF;
      v_refunds := v_refunds || jsonb_build_object('cumulative', v_cumulative);
      -- Paymob sent the total refunded so far: it covers any earlier refund
      -- whose amount was missing.
      v_clear_unknown := true;
    END IF;
  ELSE
    IF v_refunds ? v_tx_key
       OR (
         v_kind = 'legacy'
         AND v_reuse_capture
         AND v_payment.metadata->'gateway_refunds' IS NULL
         AND COALESCE(v_payment.metadata->>'gateway_refund_recorded_at', '') <> ''
       ) THEN
      RETURN jsonb_build_object('duplicate', true, 'payment_id', v_payment.id);
    END IF;
    v_refunds := v_refunds || jsonb_build_object(v_tx_key, COALESCE(p_amount_cents, 0));
  END IF;

  SELECT COALESCE(sum((value)::text::bigint), 0) INTO v_tx_sum
  FROM jsonb_each(v_refunds)
  WHERE key <> 'cumulative';
  v_total_cents := GREATEST(v_tx_sum, COALESCE(NULLIF(v_refunds->>'cumulative', '')::bigint, 0));

  v_status := v_payment.status;
  v_meta := COALESCE(p_metadata, '{}'::jsonb)
    || jsonb_build_object(
      'gateway_refunds', v_refunds,
      'gateway_refund_recorded_at', now(),
      'gateway_refund_amount_cents', v_total_cents,
      'gateway_refund_last_amount_cents', CASE WHEN v_kind = 'cumulative' THEN v_cumulative ELSE p_amount_cents END,
      'gateway_refund_last_transaction_id', p_paymob_transaction_id,
      'gateway_refund_last_kind', v_kind,
      'gateway_refund_amount_unknown', v_amount_unknown,
      'gateway_refund_voided', COALESCE(p_is_voided, false),
      'needs_admin_review', true
    );
  -- #550: a refund with no amount keeps blocking wallet refunds until Paymob
  -- sends the total, even when a refund transaction with its own amount comes
  -- in between.
  IF v_amount_unknown THEN
    v_meta := v_meta || jsonb_build_object(
      'gateway_refund_unknown_since',
      COALESCE(v_payment.metadata->'gateway_refund_unknown_since', to_jsonb(now()))
    );
  END IF;

  UPDATE public.payments
  SET metadata = (
    COALESCE(metadata, '{}'::jsonb)
    - 'paymob_resolved_at'
    - 'paymob_resolved_by'
    - 'paymob_resolve_note'
    - CASE WHEN v_clear_unknown THEN 'gateway_refund_unknown_since' ELSE '' END
  ) || v_meta
  WHERE id = v_payment.id;

  -- A refund transaction of its own is recorded once by its id. A callback on the
  -- original transaction keeps that transaction's capture event.
  IF v_kind <> 'cumulative' AND NOT v_reuse_capture THEN
    INSERT INTO public.paymob_webhook_events (paymob_transaction_id, payment_id, outcome)
    VALUES (p_paymob_transaction_id, v_payment.id, 'refunded')
    ON CONFLICT (paymob_transaction_id) DO UPDATE SET
      payment_id = EXCLUDED.payment_id,
      outcome = EXCLUDED.outcome,
      processed_at = now();
  END IF;

  -- #598: anything now refunded twice (card + wallet) comes back from the wallet.
  IF v_payment.booking_id IS NOT NULL THEN
    v_recovery := public.recover_card_refund_overpay(
      v_payment.id,
      'card_overpay:' || p_paymob_transaction_id::text || ':' || v_total_cents::text
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment.id,
    'status', v_status,
    'outcome', 'refunded',
    'refund_kind', v_kind,
    'capture_preserved', v_reuse_capture,
    'refunded_total_cents', v_total_cents,
    'card_overpay', v_recovery
  );
END;
$$;
REVOKE ALL ON FUNCTION public.paymob_apply_refund_webhook(bigint, bigint, bigint, boolean, jsonb, text, bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paymob_apply_refund_webhook(bigint, bigint, bigint, boolean, jsonb, text, bigint)
  TO service_role;

-- Admin «اخصم من المحفظة»: try again with what the wallet holds now.
CREATE OR REPLACE FUNCTION public.admin_recover_card_overpay(p_payment_id uuid, p_idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(btrim(COALESCE(p_idempotency_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'WALLET_IDEMPOTENCY_KEY_REQUIRED: An idempotency key is required.' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('app.audit_reason', 'Card refund overpay recovered by admin', true);
  RETURN public.recover_card_refund_overpay(
    p_payment_id,
    'card_overpay_admin:' || p_payment_id::text || ':' || btrim(p_idempotency_key),
    v_admin
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_recover_card_overpay(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_recover_card_overpay(uuid, text) TO authenticated;

-- Admin: what this payment's booking got twice (for the money card).
CREATE OR REPLACE FUNCTION public.admin_card_overpay_state(p_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_booking uuid;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  SELECT p.booking_id INTO v_booking FROM public.payments p WHERE p.id = p_payment_id;
  IF v_booking IS NULL THEN
    RETURN jsonb_build_object('outstanding', 0, 'recovered', 0, 'overpaid', 0);
  END IF;
  RETURN public.booking_card_overpay_state(v_booking);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_card_overpay_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_card_overpay_state(uuid) TO authenticated;

-- Resolving a Paymob flag. Re-derived from 20261126130100_audit_money_batch_a.sql.
-- #598: while money paid twice is still outstanding the flag stays open, unless
-- the admin explicitly decides not to take it back (p_waive_overpay).
DROP FUNCTION IF EXISTS public.admin_resolve_paymob_flag(uuid, bigint, text);
CREATE OR REPLACE FUNCTION public.admin_resolve_paymob_flag(
  p_payment_id uuid,
  p_unmapped_transaction_id bigint,
  p_note text,
  p_waive_overpay boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_pay public.payments%ROWTYPE;
  v_unmapped public.paymob_unmapped_captures%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_resolved jsonb;
  v_customer uuid;
  v_outstanding numeric := 0;
  v_waived numeric;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'A resolution note is required.' USING ERRCODE = '23514';
  END IF;
  IF p_payment_id IS NULL AND (p_unmapped_transaction_id IS NULL OR p_unmapped_transaction_id <= 0) THEN
    RAISE EXCEPTION 'Payment or unmapped transaction id is required.' USING ERRCODE = '23514';
  END IF;

  v_resolved := jsonb_build_object(
    'paymob_resolved_at', now(),
    'paymob_resolved_by', v_admin,
    'paymob_resolve_note', v_note,
    'needs_admin_review', false
  );

  IF p_payment_id IS NOT NULL THEN
    SELECT b.customer_id INTO v_customer
    FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
    WHERE p.id = p_payment_id;
    IF v_customer IS NOT NULL THEN
      PERFORM public.lock_customer_debts(v_customer);
      PERFORM public.lock_customer_wallet(v_customer);
    END IF;

    SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0002';
    END IF;

    -- #598
    IF v_pay.booking_id IS NOT NULL THEN
      v_outstanding := COALESCE(
        (public.booking_card_overpay_state(v_pay.booking_id)->>'outstanding')::numeric, 0);
    END IF;
    IF v_outstanding > 0 AND NOT COALESCE(p_waive_overpay, false) THEN
      RAISE EXCEPTION 'CARD_OVERPAY_OUTSTANDING: % still to take back from the wallet.', v_outstanding
        USING ERRCODE = '23514';
    END IF;
    IF v_outstanding > 0 THEN
      v_waived := COALESCE(NULLIF(v_pay.metadata->>'card_overpay_waived_total', '')::numeric, 0);
      v_resolved := v_resolved || jsonb_build_object(
        'card_overpay_waived_total', v_waived + v_outstanding,
        'card_overpay_waived_at', now(),
        'card_overpay_waived_by', v_admin,
        'card_overpay_outstanding', 0
      );
    END IF;

    PERFORM set_config('app.ledger_internal_capture', 'on', true);
    UPDATE public.payments
    SET metadata = (
      COALESCE(metadata, '{}'::jsonb)
      - 'capture_shortfall'
      - 'capture_shortfall_recorded_at'
      - 'card_overpay_outstanding_since'
    ) || v_resolved
    WHERE id = p_payment_id;
    PERFORM set_config('app.ledger_internal_capture', 'off', true);

    -- #519 / #526: the provider payout held on this flag is released now.
    IF v_pay.booking_id IS NOT NULL THEN
      PERFORM public.ledger_apply_booking_shares(v_pay.booking_id);
    END IF;
  END IF;

  IF p_unmapped_transaction_id IS NOT NULL AND p_unmapped_transaction_id > 0 THEN
    SELECT * INTO v_unmapped
    FROM public.paymob_unmapped_captures
    WHERE paymob_transaction_id = p_unmapped_transaction_id
    FOR UPDATE;
    IF FOUND THEN
      UPDATE public.paymob_unmapped_captures
      SET
        needs_admin_review = false,
        metadata = COALESCE(metadata, '{}'::jsonb) || v_resolved
      WHERE paymob_transaction_id = p_unmapped_transaction_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', p_payment_id,
    'unmapped_transaction_id', p_unmapped_transaction_id,
    'waived_overpay', v_outstanding
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_resolve_paymob_flag(uuid, bigint, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_paymob_flag(uuid, bigint, text, boolean) TO authenticated;

-- ===========================================================================
-- #599: first-lesson guarantee can't be farmed
-- ===========================================================================
-- Rules:
--   * only lessons paid upfront (card, wallet, confirmed InstaPay), never cash;
--   * per tutor at most N instant refunds in a rolling 30 days (default 3);
--     beyond that a claim waits for admin review instead of an instant refund;
--   * a tutor whose claims are more than R of their first lessons (default 30%,
--     with at least M first lessons, default 5) is flagged in admin «مشاكل».

-- Settings validation. Re-derived from 20261128160000_launch_offers.sql; the
-- three new keys are optional (defaults apply when missing).
CREATE OR REPLACE FUNCTION public.tg_validate_launch_offer_settings()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v jsonb := NEW.value;
  v_num numeric;
  v_key text;
  v_slug jsonb;
BEGIN
  IF NEW.key NOT IN ('first_lesson_guarantee', 'launch_commission') THEN
    RETURN NEW;
  END IF;

  IF jsonb_typeof(v) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: % must be an object.', NEW.key USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(v->'enabled') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: enabled must be true or false.' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(v->'category_slugs') IS DISTINCT FROM 'array'
     OR jsonb_array_length(v->'category_slugs') = 0 THEN
    RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: category_slugs must be a non-empty list.' USING ERRCODE = '23514';
  END IF;
  FOR v_slug IN SELECT * FROM jsonb_array_elements(v->'category_slugs') LOOP
    IF jsonb_typeof(v_slug) IS DISTINCT FROM 'string' OR btrim(v_slug #>> '{}') = '' THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: category_slugs must hold category slugs.' USING ERRCODE = '23514';
    END IF;
  END LOOP;

  IF NEW.key = 'first_lesson_guarantee' THEN
    IF jsonb_typeof(v->'window_hours') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: window_hours must be a whole number from 1 to 168.' USING ERRCODE = '23514';
    END IF;
    v_num := (v->>'window_hours')::numeric;
    IF v_num <> trunc(v_num) OR v_num < 1 OR v_num > 168 THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: window_hours must be a whole number from 1 to 168.' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(v->'max_per_30_days') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: max_per_30_days must be a whole number from 1 to 10.' USING ERRCODE = '23514';
    END IF;
    v_num := (v->>'max_per_30_days')::numeric;
    IF v_num <> trunc(v_num) OR v_num < 1 OR v_num > 10 THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: max_per_30_days must be a whole number from 1 to 10.' USING ERRCODE = '23514';
    END IF;
    -- #599
    IF v ? 'max_per_tutor_30_days' THEN
      IF jsonb_typeof(v->'max_per_tutor_30_days') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: max_per_tutor_30_days must be a whole number from 1 to 50.' USING ERRCODE = '23514';
      END IF;
      v_num := (v->>'max_per_tutor_30_days')::numeric;
      IF v_num <> trunc(v_num) OR v_num < 1 OR v_num > 50 THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: max_per_tutor_30_days must be a whole number from 1 to 50.' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF v ? 'tutor_flag_ratio' THEN
      IF jsonb_typeof(v->'tutor_flag_ratio') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: tutor_flag_ratio must be a number from 0.05 to 1.' USING ERRCODE = '23514';
      END IF;
      v_num := (v->>'tutor_flag_ratio')::numeric;
      IF v_num < 0.05 OR v_num > 1 OR v_num <> round(v_num, 2) THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: tutor_flag_ratio must be a number from 0.05 to 1.' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF v ? 'tutor_flag_min_first_lessons' THEN
      IF jsonb_typeof(v->'tutor_flag_min_first_lessons') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: tutor_flag_min_first_lessons must be a whole number from 1 to 1000.' USING ERRCODE = '23514';
      END IF;
      v_num := (v->>'tutor_flag_min_first_lessons')::numeric;
      IF v_num <> trunc(v_num) OR v_num < 1 OR v_num > 1000 THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: tutor_flag_min_first_lessons must be a whole number from 1 to 1000.' USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSE
    FOREACH v_key IN ARRAY ARRAY['percent_in_person', 'percent_online'] LOOP
      IF v->v_key IS NULL OR v->v_key = 'null'::jsonb THEN
        CONTINUE;
      END IF;
      IF jsonb_typeof(v->v_key) IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: % must be empty or a number from 0 to 50 with at most 2 decimals.', v_key
          USING ERRCODE = '23514';
      END IF;
      v_num := (v->>v_key)::numeric;
      IF v_num < 0 OR v_num > 50 OR v_num <> round(v_num, 2) THEN
        RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: % must be empty or a number from 0 to 50 with at most 2 decimals.', v_key
          USING ERRCODE = '23514';
      END IF;
    END LOOP;
    IF jsonb_typeof(v->'duration_days') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: duration_days must be a whole number from 1 to 365.' USING ERRCODE = '23514';
    END IF;
    v_num := (v->>'duration_days')::numeric;
    IF v_num <> trunc(v_num) OR v_num < 1 OR v_num > 365 THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: duration_days must be a whole number from 1 to 365.' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(v->'starts_at') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: starts_at must be a date and time.' USING ERRCODE = '23514';
    END IF;
    BEGIN
      PERFORM (v->>'starts_at')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'LAUNCH_OFFER_INVALID: starts_at must be a date and time.' USING ERRCODE = '23514';
    END;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_validate_launch_offer_settings() FROM PUBLIC, anon, authenticated;

UPDATE public.settings
SET value = jsonb_build_object(
      'max_per_tutor_30_days', 3,
      'tutor_flag_ratio', 0.3,
      'tutor_flag_min_first_lessons', 5
    ) || value
WHERE key = 'first_lesson_guarantee';

-- Claims can now wait for review or be rejected (no wallet money in either).
ALTER TABLE public.first_lesson_guarantee_claims ALTER COLUMN wallet_entry_id DROP NOT NULL;
ALTER TABLE public.first_lesson_guarantee_claims
  ADD COLUMN IF NOT EXISTS decided_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS decided_by uuid NULL,
  ADD COLUMN IF NOT EXISTS decision_note text NULL;
ALTER TABLE public.first_lesson_guarantee_claims DROP CONSTRAINT IF EXISTS first_lesson_guarantee_claims_status_check;
ALTER TABLE public.first_lesson_guarantee_claims
  ADD CONSTRAINT first_lesson_guarantee_claims_status_check
  CHECK (status IN ('claimed', 'reversed', 'pending_review', 'rejected'));
ALTER TABLE public.first_lesson_guarantee_claims DROP CONSTRAINT IF EXISTS first_lesson_guarantee_claims_reversal_shape;
ALTER TABLE public.first_lesson_guarantee_claims
  ADD CONSTRAINT first_lesson_guarantee_claims_reversal_shape CHECK (
    (status = 'claimed' AND wallet_entry_id IS NOT NULL
      AND reversed_at IS NULL AND reversal_wallet_entry_id IS NULL)
    OR (status = 'reversed' AND wallet_entry_id IS NOT NULL
      AND reversed_at IS NOT NULL AND reversal_wallet_entry_id IS NOT NULL)
    OR (status = 'pending_review' AND wallet_entry_id IS NULL
      AND reversed_at IS NULL AND reversal_wallet_entry_id IS NULL AND decided_at IS NULL)
    OR (status = 'rejected' AND wallet_entry_id IS NULL
      AND reversed_at IS NULL AND reversal_wallet_entry_id IS NULL AND decided_at IS NOT NULL)
  );
CREATE INDEX IF NOT EXISTS idx_first_lesson_guarantee_claims_provider_created
  ON public.first_lesson_guarantee_claims (provider_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_first_lesson_guarantee_claims_pending
  ON public.first_lesson_guarantee_claims (created_at)
  WHERE status = 'pending_review';

-- The payment that paid for the lesson upfront: card / wallet (online) or a
-- confirmed InstaPay transfer. #599: cash is no longer covered.
CREATE OR REPLACE FUNCTION public.first_lesson_guarantee_payment_id(p_booking_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id
  FROM public.payments p
  WHERE p.booking_id = p_booking_id
    AND p.status IN ('captured', 'partially_refunded')
    AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
  ORDER BY (p.status = 'captured') DESC, p.captured_at DESC NULLS LAST, p.created_at DESC
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.first_lesson_guarantee_payment_id(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.first_lesson_guarantee_payment_id(uuid) TO service_role;

-- How many guarantee refunds a tutor had in the last 30 days (rejected ones
-- don't count).
CREATE OR REPLACE FUNCTION public.first_lesson_guarantee_tutor_claims_30d(p_provider_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::integer
  FROM public.first_lesson_guarantee_claims g
  WHERE g.provider_id = p_provider_id
    AND g.status IN ('claimed', 'reversed', 'pending_review')
    AND g.created_at > now() - interval '30 days';
$$;
REVOKE ALL ON FUNCTION public.first_lesson_guarantee_tutor_claims_30d(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.first_lesson_guarantee_tutor_claims_30d(uuid) TO service_role;

-- Terms. Re-derived from 20261128160000_launch_offers.sql.
-- #599: 'cash_not_covered'; rejected claims don't count toward the customer's
-- monthly limit; 'needs_review' when the tutor reached the instant limit.
CREATE OR REPLACE FUNCTION public.first_lesson_guarantee_terms(p_booking_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cfg jsonb;
  v_b public.bookings%ROWTYPE;
  v_slug text;
  v_done_at timestamptz;
  v_expires timestamptz;
  v_pay public.payments%ROWTYPE;
  v_pay_id uuid;
  v_held numeric := 0;
  v_amount numeric := 0;
  v_blocked text;
  v_used int;
  v_tutor_cap int;
  v_needs_review boolean := false;
BEGIN
  SELECT s.value INTO v_cfg FROM public.settings s WHERE s.key = 'first_lesson_guarantee';

  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('eligible', false, 'blocked', 'booking_not_found');
  END IF;

  v_done_at := COALESCE(v_b.completed_at, v_b.end_at);
  IF v_cfg IS NOT NULL THEN
    v_expires := v_done_at + make_interval(hours => (v_cfg->>'window_hours')::int);
  END IF;

  SELECT c.slug INTO v_slug
  FROM public.services sv JOIN public.categories c ON c.id = sv.category_id
  WHERE sv.id = v_b.service_id;

  IF EXISTS (SELECT 1 FROM public.first_lesson_guarantee_claims g WHERE g.booking_id = v_b.id) THEN
    v_blocked := 'already_claimed';
  ELSIF v_cfg IS NULL OR NOT COALESCE((v_cfg->>'enabled')::boolean, false) THEN
    v_blocked := 'disabled';
  ELSIF v_b.status IS DISTINCT FROM 'completed' THEN
    v_blocked := 'not_completed';
  ELSIF v_slug IS NULL OR NOT (v_cfg->'category_slugs') ? v_slug THEN
    v_blocked := 'category_not_covered';
  ELSIF EXISTS (
    SELECT 1 FROM public.bookings ob
    WHERE ob.customer_id = v_b.customer_id
      AND ob.provider_id = v_b.provider_id
      AND ob.family_member_id IS NOT DISTINCT FROM v_b.family_member_id
      AND ob.status = 'completed'
      AND ob.id <> v_b.id
      AND (COALESCE(ob.completed_at, ob.end_at), ob.created_at, ob.id)
          < (v_done_at, v_b.created_at, v_b.id)
  ) THEN
    v_blocked := 'not_first_lesson';
  ELSIF now() > v_expires THEN
    v_blocked := 'window_closed';
  ELSIF EXISTS (
    SELECT 1 FROM public.first_lesson_guarantee_claims g
    WHERE g.customer_id = v_b.customer_id AND g.provider_id = v_b.provider_id
  ) THEN
    v_blocked := 'tutor_already_used';
  ELSE
    SELECT count(*) INTO v_used
    FROM public.first_lesson_guarantee_claims g
    WHERE g.customer_id = v_b.customer_id
      AND g.status <> 'rejected'
      AND g.created_at > now() - interval '30 days';
    IF v_used >= (v_cfg->>'max_per_30_days')::int THEN
      v_blocked := 'monthly_limit';
    END IF;
  END IF;

  IF v_blocked IS NULL THEN
    v_pay_id := public.first_lesson_guarantee_payment_id(v_b.id);
    IF v_pay_id IS NULL THEN
      v_blocked := CASE
        WHEN EXISTS (
          SELECT 1 FROM public.payments p
          WHERE p.booking_id = v_b.id AND p.status IN ('pending', 'pending_review')
        ) THEN 'payment_not_settled'
        -- #599
        WHEN EXISTS (
          SELECT 1 FROM public.payments p
          WHERE p.booking_id = v_b.id AND COALESCE(p.payment_method_type, '') = 'cash'
        ) THEN 'cash_not_covered'
        ELSE 'no_payment'
      END;
    ELSE
      SELECT * INTO v_pay FROM public.payments WHERE id = v_pay_id;
      v_held := public.payment_held_after_card_refund(v_pay);
      v_amount := LEAST(GREATEST(COALESCE(v_b.price_total, 0), 0), v_held);
      IF public.payment_gateway_refund_unknown(v_pay) THEN
        v_blocked := 'card_refund_unknown';
      ELSIF public.booking_paymob_money_flag_open(v_b.id) THEN
        v_blocked := 'money_flag_open';
      ELSIF EXISTS (
        SELECT 1 FROM public.online_lesson_issue_reports r
        WHERE r.booking_id = v_b.id AND r.status = 'open'
      ) THEN
        v_blocked := 'issue_open';
      ELSIF v_amount <= 0 THEN
        v_blocked := 'nothing_left';
      END IF;
    END IF;
  END IF;

  -- #599
  IF v_blocked IS NULL THEN
    v_tutor_cap := COALESCE(NULLIF(v_cfg->>'max_per_tutor_30_days', '')::int, 3);
    v_needs_review := public.first_lesson_guarantee_tutor_claims_30d(v_b.provider_id) >= v_tutor_cap;
  END IF;

  RETURN jsonb_build_object(
    'eligible', v_blocked IS NULL,
    'blocked', v_blocked,
    'needs_review', v_needs_review,
    'booking_id', v_b.id,
    'customer_id', v_b.customer_id,
    'provider_id', v_b.provider_id,
    'payment_id', v_pay_id,
    'payment_method_type', v_pay.payment_method_type,
    'amount', CASE WHEN v_blocked IS NULL THEN round(v_amount, 2) ELSE 0 END,
    'expires_at', v_expires
  );
END;
$$;
REVOKE ALL ON FUNCTION public.first_lesson_guarantee_terms(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.first_lesson_guarantee_terms(uuid) TO service_role;

-- Customer: «الحصة مكانتش مناسبة». Re-derived from 20261128160000_launch_offers.sql.
-- #599: when the tutor reached the instant limit the claim waits for admin
-- review (no money moves yet). One claim at a time per tutor (advisory lock).
CREATE OR REPLACE FUNCTION public.claim_first_lesson_guarantee(p_booking_id uuid, p_feedback text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_b public.bookings%ROWTYPE;
  v_existing public.first_lesson_guarantee_claims%ROWTYPE;
  v_terms jsonb;
  v_pay public.payments%ROWTYPE;
  v_amount numeric;
  v_key text;
  v_entry_id uuid;
  v_claim_id uuid;
  v_already numeric;
  v_feedback text := NULLIF(btrim(COALESCE(p_feedback, '')), '');
  v_amount_txt text;
  v_service_ar text;
  v_service_en text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF v_feedback IS NOT NULL AND char_length(v_feedback) > 500 THEN
    v_feedback := left(v_feedback, 500);
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR v_b.customer_id <> v_uid THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Same lock order as every wallet refund path: debts, wallet, payment.
  PERFORM public.lock_customer_debts(v_b.customer_id);
  PERFORM public.lock_customer_wallet(v_b.customer_id);
  -- #599: the per-tutor count is read and written under one lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('first_lesson_guarantee_tutor:' || v_b.provider_id::text, 0));

  SELECT * INTO v_existing FROM public.first_lesson_guarantee_claims g WHERE g.booking_id = p_booking_id;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'claim_id', v_existing.id,
      'amount', v_existing.amount,
      'wallet_entry_id', v_existing.wallet_entry_id,
      'status', v_existing.status,
      'replayed', true
    );
  END IF;

  v_terms := public.first_lesson_guarantee_terms(p_booking_id);
  IF v_terms->>'blocked' IS NOT NULL THEN
    RAISE EXCEPTION 'GUARANTEE_BLOCKED:%', v_terms->>'blocked' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = (v_terms->>'payment_id')::uuid FOR UPDATE;
  -- Re-read the terms now that the payment row is locked.
  v_terms := public.first_lesson_guarantee_terms(p_booking_id);
  IF v_terms->>'blocked' IS NOT NULL OR (v_terms->>'payment_id')::uuid IS DISTINCT FROM v_pay.id THEN
    RAISE EXCEPTION 'GUARANTEE_BLOCKED:%', COALESCE(v_terms->>'blocked', 'changed') USING ERRCODE = '23514';
  END IF;
  v_amount := (v_terms->>'amount')::numeric;

  SELECT s.name_ar, s.name_en INTO v_service_ar, v_service_en
  FROM public.services s WHERE s.id = v_b.service_id;
  v_amount_txt := trim(to_char(v_amount, 'FM999999990.##'));

  -- #599: over the tutor's instant limit, the claim waits for admin review.
  IF COALESCE((v_terms->>'needs_review')::boolean, false) THEN
    INSERT INTO public.first_lesson_guarantee_claims (
      booking_id, customer_id, provider_id, family_member_id, payment_id, amount,
      wallet_entry_id, feedback, status
    ) VALUES (
      v_b.id, v_b.customer_id, v_b.provider_id, v_b.family_member_id, v_pay.id, v_amount,
      NULL, v_feedback, 'pending_review'
    )
    RETURNING id INTO v_claim_id;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_b.customer_id,
      'first_lesson_guarantee_review',
      'booking',
      'We are reviewing your request',
      'Your first-lesson guarantee request is with our team. We will tell you as soon as it is decided.',
      'We are reviewing your request',
      'طلبك وصلنا وبنراجعه',
      'Your first-lesson guarantee request is with our team. We will tell you as soon as it is decided.',
      'طلب ضمان أول حصة وصل فريقنا، وهنبلغك أول ما نراجعه',
      jsonb_build_object('amount', v_amount, 'booking_id', v_b.id, 'claim_id', v_claim_id),
      '/booking/' || v_b.id::text,
      v_b.id
    );

    RETURN jsonb_build_object(
      'claim_id', v_claim_id,
      'amount', v_amount,
      'wallet_entry_id', NULL,
      'status', 'pending_review',
      'replayed', false
    );
  END IF;

  v_key := 'first_lesson_guarantee:' || p_booking_id::text;
  v_entry_id := public.customer_wallet_insert_entry(
    v_b.customer_id,
    'credit',
    v_amount,
    'first_lesson_guarantee',
    v_b.id,
    v_pay.id,
    NULL,
    v_key,
    jsonb_build_object(
      'note', 'ضمان أول حصة',
      'admin_reason', 'ضمان أول حصة',
      'feedback', v_feedback,
      'provider_id', v_b.provider_id,
      'payment_method_type', v_pay.payment_method_type
    )
  );

  INSERT INTO public.first_lesson_guarantee_claims (
    booking_id, customer_id, provider_id, family_member_id, payment_id, amount,
    wallet_entry_id, feedback
  ) VALUES (
    v_b.id, v_b.customer_id, v_b.provider_id, v_b.family_member_id, v_pay.id, v_amount,
    v_entry_id, v_feedback
  )
  RETURNING id INTO v_claim_id;

  -- The payment stays captured: the tutor's share and the ledger are untouched.
  -- The refunded total is tracked on the payment so every later refund (admin
  -- or automatic) starts from what is still held.
  PERFORM set_config('app.audit_reason', 'First lesson guarantee', true);
  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  v_already := COALESCE(NULLIF(v_pay.metadata->>'wallet_refunded_total', '')::numeric, 0);
  UPDATE public.payments
  SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'wallet_refunded_total', v_already + v_amount,
        'first_lesson_guarantee', jsonb_build_object(
          'claim_id', v_claim_id,
          'amount', v_amount,
          'wallet_entry_id', v_entry_id,
          'recorded_at', now()
        )
      )
  WHERE id = v_pay.id;
  PERFORM set_config('app.ledger_internal_capture', 'off', true);
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  INSERT INTO public.notifications (
    user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
    payload, deep_link, booking_id
  ) VALUES (
    v_b.customer_id,
    'wallet_first_lesson_guarantee',
    'booking',
    'Lesson price back in your wallet',
    v_amount_txt || ' EGP for your first ' || COALESCE(v_service_en, 'lesson') || ' with this tutor is back in your Famy wallet.',
    'Lesson price back in your wallet',
    'رجعنالك فلوس الحصة في المحفظة',
    v_amount_txt || ' EGP for your first ' || COALESCE(v_service_en, 'lesson') || ' with this tutor is back in your Famy wallet.',
    'رجعنالك ' || v_amount_txt || ' ج.م في محفظتك من أول حصة مع المدرس، وتقدر تستخدمهم في أي حجز جاي',
    jsonb_build_object('wallet_entry_id', v_entry_id, 'amount', v_amount, 'booking_id', v_b.id, 'claim_id', v_claim_id),
    '/wallet',
    v_b.id
  );

  RETURN jsonb_build_object(
    'claim_id', v_claim_id,
    'amount', v_amount,
    'wallet_entry_id', v_entry_id,
    'status', 'claimed',
    'replayed', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.claim_first_lesson_guarantee(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_first_lesson_guarantee(uuid, text) TO authenticated;

-- Admin: approve or reject a claim waiting for review (#599).
CREATE OR REPLACE FUNCTION public.admin_decide_first_lesson_guarantee(
  p_claim_id uuid,
  p_approve boolean,
  p_note text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_claim public.first_lesson_guarantee_claims%ROWTYPE;
  v_b public.bookings%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_held numeric;
  v_amount numeric;
  v_entry_id uuid;
  v_already numeric;
  v_amount_txt text;
  v_service_en text;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'A decision is required.' USING ERRCODE = '23514';
  END IF;
  IF NOT p_approve AND v_note IS NULL THEN
    RAISE EXCEPTION 'WALLET_REASON_REQUIRED: A reason is required.' USING ERRCODE = '23514';
  END IF;
  IF NULLIF(btrim(COALESCE(p_idempotency_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'WALLET_IDEMPOTENCY_KEY_REQUIRED: An idempotency key is required.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_claim FROM public.first_lesson_guarantee_claims g WHERE g.id = p_claim_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Claim not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.lock_customer_debts(v_claim.customer_id);
  PERFORM public.lock_customer_wallet(v_claim.customer_id);
  SELECT * INTO v_claim FROM public.first_lesson_guarantee_claims g WHERE g.id = p_claim_id FOR UPDATE;

  IF v_claim.status <> 'pending_review' THEN
    IF (p_approve AND v_claim.status IN ('claimed', 'reversed'))
       OR (NOT p_approve AND v_claim.status = 'rejected') THEN
      RETURN jsonb_build_object(
        'claim_id', v_claim.id, 'status', v_claim.status,
        'amount', v_claim.amount, 'replayed', true
      );
    END IF;
    RAISE EXCEPTION 'GUARANTEE_ALREADY_DECIDED' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = v_claim.booking_id;

  IF NOT p_approve THEN
    UPDATE public.first_lesson_guarantee_claims
    SET status = 'rejected', decided_at = now(), decided_by = v_admin, decision_note = v_note
    WHERE id = v_claim.id;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_claim.customer_id,
      'first_lesson_guarantee_rejected',
      'booking',
      'Guarantee request reviewed',
      'We reviewed your first-lesson guarantee request and could not refund this lesson. Contact support if you have a question.',
      'Guarantee request reviewed',
      'راجعنا طلبك',
      'We reviewed your first-lesson guarantee request and could not refund this lesson. Contact support if you have a question.',
      'راجعنا طلب ضمان أول حصة ومش هنقدر نرجع فلوس الحصة دي، ولو عندك سؤال كلم الدعم',
      jsonb_build_object('booking_id', v_claim.booking_id, 'claim_id', v_claim.id),
      '/booking/' || v_claim.booking_id::text,
      v_claim.booking_id
    );
    RETURN jsonb_build_object('claim_id', v_claim.id, 'status', 'rejected', 'amount', v_claim.amount, 'replayed', false);
  END IF;

  -- Approve: same money checks as an instant claim, on the payment as it is now.
  SELECT * INTO v_pay FROM public.payments WHERE id = v_claim.payment_id FOR UPDATE;
  IF public.payment_gateway_refund_unknown(v_pay) THEN
    RAISE EXCEPTION 'GUARANTEE_BLOCKED:card_refund_unknown' USING ERRCODE = '23514';
  END IF;
  IF public.booking_paymob_money_flag_open(v_claim.booking_id) THEN
    RAISE EXCEPTION 'GUARANTEE_BLOCKED:money_flag_open' USING ERRCODE = '23514';
  END IF;
  v_held := public.payment_held_after_card_refund(v_pay);
  v_amount := round(LEAST(v_claim.amount, v_held), 2);
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'GUARANTEE_BLOCKED:nothing_left' USING ERRCODE = '23514';
  END IF;

  v_entry_id := public.customer_wallet_insert_entry(
    v_claim.customer_id,
    'credit',
    v_amount,
    'first_lesson_guarantee',
    v_claim.booking_id,
    v_pay.id,
    v_admin,
    'first_lesson_guarantee:' || v_claim.booking_id::text,
    jsonb_build_object(
      'note', 'ضمان أول حصة',
      'admin_reason', COALESCE(v_note, 'ضمان أول حصة بعد المراجعة'),
      'feedback', v_claim.feedback,
      'provider_id', v_claim.provider_id,
      'payment_method_type', v_pay.payment_method_type,
      'reviewed', true
    )
  );

  UPDATE public.first_lesson_guarantee_claims
  SET status = 'claimed', amount = v_amount, wallet_entry_id = v_entry_id,
      decided_at = now(), decided_by = v_admin, decision_note = v_note
  WHERE id = v_claim.id;

  PERFORM set_config('app.audit_reason', 'First lesson guarantee approved after review', true);
  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  v_already := COALESCE(NULLIF(v_pay.metadata->>'wallet_refunded_total', '')::numeric, 0);
  UPDATE public.payments
  SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'wallet_refunded_total', v_already + v_amount,
        'first_lesson_guarantee', jsonb_build_object(
          'claim_id', v_claim.id,
          'amount', v_amount,
          'wallet_entry_id', v_entry_id,
          'recorded_at', now(),
          'reviewed_by', v_admin
        )
      )
  WHERE id = v_pay.id;
  PERFORM set_config('app.ledger_internal_capture', 'off', true);
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  SELECT s.name_en INTO v_service_en FROM public.services s WHERE s.id = v_b.service_id;
  v_amount_txt := trim(to_char(v_amount, 'FM999999990.##'));
  INSERT INTO public.notifications (
    user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
    payload, deep_link, booking_id
  ) VALUES (
    v_claim.customer_id,
    'wallet_first_lesson_guarantee',
    'booking',
    'Lesson price back in your wallet',
    v_amount_txt || ' EGP for your first ' || COALESCE(v_service_en, 'lesson') || ' with this tutor is back in your Famy wallet.',
    'Lesson price back in your wallet',
    'رجعنالك فلوس الحصة في المحفظة',
    v_amount_txt || ' EGP for your first ' || COALESCE(v_service_en, 'lesson') || ' with this tutor is back in your Famy wallet.',
    'رجعنالك ' || v_amount_txt || ' ج.م في محفظتك من أول حصة مع المدرس، وتقدر تستخدمهم في أي حجز جاي',
    jsonb_build_object('wallet_entry_id', v_entry_id, 'amount', v_amount, 'booking_id', v_claim.booking_id, 'claim_id', v_claim.id),
    '/wallet',
    v_claim.booking_id
  );

  RETURN jsonb_build_object('claim_id', v_claim.id, 'status', 'claimed', 'amount', v_amount,
    'wallet_entry_id', v_entry_id, 'replayed', false);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_decide_first_lesson_guarantee(uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_decide_first_lesson_guarantee(uuid, boolean, text, text) TO authenticated;

-- Tutors whose guarantee claims are too many for their first lessons (#599).
CREATE OR REPLACE FUNCTION public.first_lesson_guarantee_flagged_tutors()
RETURNS TABLE (provider_id uuid, first_lessons integer, claims integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH cfg AS (
    SELECT
      COALESCE(NULLIF(s.value->>'tutor_flag_ratio', '')::numeric, 0.3) AS ratio,
      COALESCE(NULLIF(s.value->>'tutor_flag_min_first_lessons', '')::int, 5) AS min_first,
      COALESCE(s.value->'category_slugs', '[]'::jsonb) AS slugs
    FROM (SELECT (SELECT value FROM public.settings WHERE key = 'first_lesson_guarantee') AS value) s
  ),
  firsts AS (
    SELECT b.provider_id, count(DISTINCT (b.customer_id, b.family_member_id))::int AS first_lessons
    FROM public.bookings b
    JOIN public.services sv ON sv.id = b.service_id
    JOIN public.categories c ON c.id = sv.category_id
    CROSS JOIN cfg
    WHERE b.status = 'completed'
      AND cfg.slugs ? c.slug
    GROUP BY b.provider_id
  ),
  claims AS (
    SELECT g.provider_id, count(*)::int AS claims
    FROM public.first_lesson_guarantee_claims g
    WHERE g.status IN ('claimed', 'reversed', 'pending_review')
    GROUP BY g.provider_id
  )
  SELECT f.provider_id, f.first_lessons, c.claims
  FROM firsts f
  JOIN claims c ON c.provider_id = f.provider_id
  CROSS JOIN cfg
  WHERE f.first_lessons >= cfg.min_first
    AND c.claims::numeric / f.first_lessons > cfg.ratio;
$$;
REVOKE ALL ON FUNCTION public.first_lesson_guarantee_flagged_tutors() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.first_lesson_guarantee_flagged_tutors() TO service_role;

-- Admin review list: claims waiting + flagged tutors (#599).
CREATE OR REPLACE FUNCTION public.admin_first_lesson_guarantee_review()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'pending', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', g.id,
        'booking_id', g.booking_id,
        'amount', g.amount,
        'feedback', g.feedback,
        'created_at', g.created_at,
        'customer_id', g.customer_id,
        'customer_name', cp.full_name,
        'provider_id', g.provider_id,
        'provider_name', pp.full_name,
        'tutor_claims_30d', public.first_lesson_guarantee_tutor_claims_30d(g.provider_id)
      ) ORDER BY g.created_at)
      FROM public.first_lesson_guarantee_claims g
      LEFT JOIN public.profiles cp ON cp.id = g.customer_id
      LEFT JOIN public.providers pr ON pr.id = g.provider_id
      LEFT JOIN public.profiles pp ON pp.id = pr.profile_id
      WHERE g.status = 'pending_review'
    ), '[]'::jsonb),
    'flagged_tutors', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'provider_id', f.provider_id,
        'provider_name', pp.full_name,
        'first_lessons', f.first_lessons,
        'claims', f.claims
      ) ORDER BY f.claims DESC)
      FROM public.first_lesson_guarantee_flagged_tutors() f
      LEFT JOIN public.providers pr ON pr.id = f.provider_id
      LEFT JOIN public.profiles pp ON pp.id = pr.profile_id
    ), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_first_lesson_guarantee_review() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_first_lesson_guarantee_review() TO authenticated;

-- Admin: the claim on a booking. Re-derived from 20261128160000_launch_offers.sql
-- with the review fields (#599).
CREATE OR REPLACE FUNCTION public.admin_first_lesson_guarantee_for_booking(p_booking_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_claim public.first_lesson_guarantee_claims%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_claim FROM public.first_lesson_guarantee_claims g WHERE g.booking_id = p_booking_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_claim.id,
    'booking_id', v_claim.booking_id,
    'customer_id', v_claim.customer_id,
    'provider_id', v_claim.provider_id,
    'amount', v_claim.amount,
    'feedback', v_claim.feedback,
    'status', v_claim.status,
    'created_at', v_claim.created_at,
    'reversed_at', v_claim.reversed_at,
    'reverse_note', v_claim.reverse_note,
    'decided_at', v_claim.decided_at,
    'decision_note', v_claim.decision_note
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_first_lesson_guarantee_for_booking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_first_lesson_guarantee_for_booking(uuid) TO authenticated;

-- Admin: take a guarantee back. Re-derived from 20261128160000_launch_offers.sql.
-- #599: only a paid claim ('claimed') can be reversed; a claim waiting for
-- review or rejected never put money in the wallet.
CREATE OR REPLACE FUNCTION public.admin_reverse_first_lesson_guarantee(
  p_claim_id uuid,
  p_note text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_claim public.first_lesson_guarantee_claims%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_key text;
  v_entry_id uuid;
  v_balance numeric;
  v_already numeric;
  v_amount_txt text;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'WALLET_REASON_REQUIRED: A reason is required.' USING ERRCODE = '23514';
  END IF;
  IF NULLIF(btrim(COALESCE(p_idempotency_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'WALLET_IDEMPOTENCY_KEY_REQUIRED: An idempotency key is required.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_claim FROM public.first_lesson_guarantee_claims g WHERE g.id = p_claim_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Claim not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.lock_customer_debts(v_claim.customer_id);
  PERFORM public.lock_customer_wallet(v_claim.customer_id);

  SELECT * INTO v_claim FROM public.first_lesson_guarantee_claims g WHERE g.id = p_claim_id FOR UPDATE;
  v_key := 'first_lesson_guarantee_reversal:' || v_claim.id::text;
  IF v_claim.status = 'reversed' THEN
    RETURN jsonb_build_object(
      'claim_id', v_claim.id,
      'wallet_entry_id', v_claim.reversal_wallet_entry_id,
      'amount', v_claim.amount,
      'replayed', true
    );
  END IF;
  -- #599
  IF v_claim.status <> 'claimed' THEN
    RAISE EXCEPTION 'GUARANTEE_NOT_REVERSIBLE' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = v_claim.payment_id FOR UPDATE;

  v_balance := public.customer_wallet_balance_internal(v_claim.customer_id);
  IF v_balance < v_claim.amount THEN
    RAISE EXCEPTION 'WALLET_BALANCE_TOO_LOW: The wallet has % only.', v_balance USING ERRCODE = '23514';
  END IF;

  v_entry_id := public.customer_wallet_insert_entry(
    v_claim.customer_id,
    'debit',
    v_claim.amount,
    'first_lesson_guarantee_reversal',
    v_claim.booking_id,
    v_claim.payment_id,
    v_admin,
    v_key,
    jsonb_build_object(
      'admin_reason', v_note,
      'note', v_note,
      'claim_id', v_claim.id,
      'idempotency_key', btrim(p_idempotency_key)
    )
  );

  UPDATE public.first_lesson_guarantee_claims
  SET status = 'reversed',
      reversed_at = now(),
      reversed_by = v_admin,
      reverse_note = v_note,
      reversal_wallet_entry_id = v_entry_id
  WHERE id = v_claim.id;

  PERFORM set_config('app.audit_reason', 'First lesson guarantee reversed: ' || v_note, true);
  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  v_already := COALESCE(NULLIF(v_pay.metadata->>'wallet_refunded_total', '')::numeric, 0);
  UPDATE public.payments
  SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'wallet_refunded_total', GREATEST(v_already - v_claim.amount, 0),
        'first_lesson_guarantee', COALESCE(metadata->'first_lesson_guarantee', '{}'::jsonb)
          || jsonb_build_object('reversed_at', now(), 'reversal_wallet_entry_id', v_entry_id)
      )
  WHERE id = v_pay.id;
  PERFORM set_config('app.ledger_internal_capture', 'off', true);
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  v_amount_txt := trim(to_char(v_claim.amount, 'FM999999990.##'));
  INSERT INTO public.notifications (
    user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
    payload, deep_link, booking_id
  ) VALUES (
    v_claim.customer_id,
    'wallet_first_lesson_guarantee_reversed',
    'booking',
    'Wallet update',
    v_amount_txt || ' EGP was deducted from your wallet. Reason: ' || v_note,
    'Wallet update',
    'تعديل في المحفظة',
    v_amount_txt || ' EGP was deducted from your wallet. Reason: ' || v_note,
    'اتخصم ' || v_amount_txt || ' ج.م من محفظتك. السبب: ' || v_note,
    jsonb_build_object('wallet_entry_id', v_entry_id, 'amount', v_claim.amount, 'booking_id', v_claim.booking_id),
    '/wallet',
    v_claim.booking_id
  );

  RETURN jsonb_build_object(
    'claim_id', v_claim.id,
    'wallet_entry_id', v_entry_id,
    'amount', v_claim.amount,
    'replayed', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reverse_first_lesson_guarantee(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reverse_first_lesson_guarantee(uuid, text, text) TO authenticated;

-- «مشاكل». Re-derived from the latest admin_ops_problems (Production 29 Nov);
-- #599 adds 'guarantee_review' (claims waiting + flagged tutors), which opens
-- the payments «ضمان أول حصة» tab listing exactly those.
CREATE OR REPLACE FUNCTION public.admin_ops_problems()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paymob bigint;
  v_push bigint;
  v_errors bigint;
  v_guarantee bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  -- The Paymob card opens the payments 'paymob' tab: count that list.
  v_paymob := COALESCE((public.admin_payment_queue('paymob', '', 1, 0)->>'total')::bigint, 0);

  -- The notification and error cards open the monitoring page, which shows the
  -- last 7 days: count with the same summary.
  SELECT s.failed_notifications, s.recent_errors
  INTO v_push, v_errors
  FROM public.admin_monitoring_summary(now() - interval '7 days') s;

  SELECT
    (SELECT count(*) FROM public.first_lesson_guarantee_claims g WHERE g.status = 'pending_review')
    + (SELECT count(*) FROM public.first_lesson_guarantee_flagged_tutors())
  INTO v_guarantee;

  RETURN jsonb_build_object(
    'paymob_flags', v_paymob,
    'push_failures', COALESCE(v_push, 0),
    'app_errors', COALESCE(v_errors, 0),
    'stuck_pending', cardinality(public.admin_ops_problem_booking_ids('stuck_pending')),
    'stuck_active', cardinality(public.admin_ops_problem_booking_ids('stuck_active')),
    'attendance_failed', cardinality(public.admin_ops_problem_booking_ids('attendance_failed')),
    'guarantee_review', COALESCE(v_guarantee, 0)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_ops_problems() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ops_problems() TO authenticated;

-- ===========================================================================
-- #600: small security gaps
-- ===========================================================================
ALTER FUNCTION public.is_phase1_category_slug(text) SET search_path = public;

-- Only admins may ask whether ANOTHER user has a role through the API.
-- Re-derived from the latest has_role (admin MFA rule kept). PostgREST sets
-- request.path for every API call, so a direct /rpc/has_role call for someone
-- else returns false for non-admins. Calls made inside policies and other
-- functions (a different request path) are unchanged, so RLS keeps working.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _user_id IS DISTINCT FROM auth.uid()
      AND COALESCE(current_setting('request.path', true), '') ~* '/rpc/has_role/?$'
      AND NOT EXISTS (
        SELECT 1 FROM public.user_roles r
        WHERE r.user_id = auth.uid() AND r.role = 'admin'::app_role
      )
    THEN false
    ELSE
      EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
      AND (
        _role <> 'admin'::app_role
        OR _user_id IS DISTINCT FROM auth.uid()
        -- Read the claim the way auth.jwt() does (per-claim setting, then the JSON
        -- claims), so this also works where auth.jwt() is unavailable.
        OR coalesce(
          nullif(current_setting('request.jwt.claim.aal', true), ''),
          nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal',
          ''
        ) = 'aal2'
      )
  END;
$$;

-- is_admin_account(uuid) is only used inside SECURITY DEFINER functions and no
-- policy, so the API doesn't need it at all.
REVOKE ALL ON FUNCTION public.is_admin_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_account(uuid) TO service_role;

-- «ترجم» on a review: per signed-in user and per IP limits, and a per-user
-- daily character budget, on top of the global daily budget.
CREATE TABLE IF NOT EXISTS public.review_translation_requests (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL,
  ip_hash text NOT NULL CHECK (char_length(ip_hash) BETWEEN 8 AND 128),
  chars integer NOT NULL DEFAULT 0 CHECK (chars >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_review_translation_requests_user
  ON public.review_translation_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_review_translation_requests_ip
  ON public.review_translation_requests (ip_hash, created_at DESC);
ALTER TABLE public.review_translation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.review_translation_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.review_translation_requests TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.review_translation_requests_id_seq TO service_role;

-- Returns 'ok', 'rate_limited' or 'budget_exceeded'. p_chars = 0 is a request
-- that only reads the cache; it still counts toward the request limits.
CREATE OR REPLACE FUNCTION public.reserve_review_translation_request(
  p_user_id uuid,
  p_ip_hash text,
  p_chars integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_hour int;
  v_ip_hour int;
  v_user_day_chars bigint;
BEGIN
  IF p_user_id IS NULL OR p_ip_hash IS NULL OR char_length(p_ip_hash) < 8 THEN
    RETURN 'rate_limited';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('review_translation:' || p_user_id::text, 0));

  SELECT count(*) INTO v_user_hour FROM public.review_translation_requests
  WHERE user_id = p_user_id AND created_at > now() - interval '1 hour';
  SELECT count(*) INTO v_ip_hour FROM public.review_translation_requests
  WHERE ip_hash = p_ip_hash AND created_at > now() - interval '1 hour';
  IF v_user_hour >= 40 OR v_ip_hour >= 80 THEN
    RETURN 'rate_limited';
  END IF;

  SELECT COALESCE(sum(chars), 0) INTO v_user_day_chars FROM public.review_translation_requests
  WHERE user_id = p_user_id AND created_at > now() - interval '24 hours';
  IF v_user_day_chars + GREATEST(COALESCE(p_chars, 0), 0) > 20000 THEN
    RETURN 'budget_exceeded';
  END IF;

  INSERT INTO public.review_translation_requests (user_id, ip_hash, chars)
  VALUES (p_user_id, p_ip_hash, GREATEST(COALESCE(p_chars, 0), 0));

  DELETE FROM public.review_translation_requests WHERE created_at < now() - interval '3 days';
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_review_translation_request(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_review_translation_request(uuid, text, integer) TO service_role;

-- ===========================================================================
-- Lesson reports in the reader's language (PO request; same pipeline as #584)
-- ===========================================================================
-- Translated: covered, homework, music_piece. Quran ranges and levels are
-- structured and already shown in the reader's language.
CREATE OR REPLACE FUNCTION public.tg_lesson_report_text_translation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.forget_text_translations('lesson_report', OLD.id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' OR NEW.covered IS DISTINCT FROM OLD.covered THEN
    PERFORM public.enqueue_text_translation(
      'lesson_report', NEW.id, 'covered', jsonb_build_object('text', NEW.covered));
  END IF;
  IF TG_OP = 'INSERT' OR NEW.homework IS DISTINCT FROM OLD.homework THEN
    PERFORM public.enqueue_text_translation(
      'lesson_report', NEW.id, 'homework', jsonb_build_object('text', NEW.homework));
  END IF;
  IF TG_OP = 'INSERT' OR NEW.music_piece IS DISTINCT FROM OLD.music_piece THEN
    PERFORM public.enqueue_text_translation(
      'lesson_report', NEW.id, 'music_piece', jsonb_build_object('text', NEW.music_piece));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_lesson_report_text_translation skipped: %', SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.tg_lesson_report_text_translation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_lesson_report_text_translation ON public.lesson_reports;
CREATE TRIGGER trg_lesson_report_text_translation
  AFTER INSERT OR UPDATE OF covered, homework, music_piece OR DELETE ON public.lesson_reports
  FOR EACH ROW EXECUTE FUNCTION public.tg_lesson_report_text_translation();

-- Readers: re-derived from 20261129090000_translate_provider_credentials.sql;
-- every existing branch unchanged, plus 'lesson_report'.
CREATE OR REPLACE FUNCTION public.get_text_translations(
  p_entity_type text,
  p_entity_ids uuid[],
  p_lang text
)
RETURNS TABLE (
  entity_id uuid,
  field text,
  translated_text text,
  source_lang text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := v_uid IS NOT NULL AND public.has_role(v_uid, 'admin');
BEGIN
  IF p_lang NOT IN ('ar', 'en')
     OR p_entity_ids IS NULL
     OR cardinality(p_entity_ids) = 0
     OR cardinality(p_entity_ids) > 200 THEN
    RETURN;
  END IF;

  IF p_entity_type = 'provider' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.providers p ON p.id = t.entity_id
    WHERE t.entity_type = 'provider'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND p.deleted_at IS NULL
      AND (
        p.onboarding_status = 'APPROVED'
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'provider_service' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_services ps ON ps.id = t.entity_id
    JOIN public.providers p ON p.id = ps.provider_id
    WHERE t.entity_type = 'provider_service'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND p.deleted_at IS NULL
      AND (
        p.onboarding_status = 'APPROVED'
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'review' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.reviews r ON r.id = t.entity_id
    WHERE t.entity_type = 'review'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND ((r.deleted_at IS NULL AND r.moderation_hidden_at IS NULL) OR v_is_admin);
  ELSIF p_entity_type = 'provider_education' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_education e ON e.id = t.entity_id
    JOIN public.providers p ON p.id = e.provider_id
    WHERE t.entity_type = 'provider_education'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND (
        (p.onboarding_status = 'APPROVED' AND p.deleted_at IS NULL AND p.is_active)
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'provider_experience' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_work_experience w ON w.id = t.entity_id
    JOIN public.providers p ON p.id = w.provider_id
    WHERE t.entity_type = 'provider_experience'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND (
        (p.onboarding_status = 'APPROVED' AND p.deleted_at IS NULL AND p.is_active)
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'provider_certificate' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_certificates c ON c.id = t.entity_id
    JOIN public.providers p ON p.id = c.provider_id
    WHERE t.entity_type = 'provider_certificate'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND (
        (c.status = 'verified'
          AND p.onboarding_status = 'APPROVED' AND p.deleted_at IS NULL AND p.is_active)
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'lesson_report' THEN
    -- Only people who may read the report itself (provider, customer, linked
    -- parent, admin).
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.lesson_reports r ON r.id = t.entity_id
    WHERE t.entity_type = 'lesson_report'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND public.lesson_report_viewer_role(r.booking_id, v_uid) IS NOT NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_text_translations(text, uuid[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_text_translations(text, uuid[], text)
  TO anon, authenticated, service_role;


-- Backfill existing reports (jobs only; the worker translates them).
SELECT public.enqueue_text_translation('lesson_report', r.id, 'covered',
         jsonb_build_object('text', r.covered))
FROM public.lesson_reports r WHERE r.covered IS NOT NULL;
SELECT public.enqueue_text_translation('lesson_report', r.id, 'homework',
         jsonb_build_object('text', r.homework))
FROM public.lesson_reports r WHERE r.homework IS NOT NULL;
SELECT public.enqueue_text_translation('lesson_report', r.id, 'music_piece',
         jsonb_build_object('text', r.music_piece))
FROM public.lesson_reports r WHERE r.music_piece IS NOT NULL;

NOTIFY pgrst, 'reload schema';
