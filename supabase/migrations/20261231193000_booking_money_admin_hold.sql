-- Issue #1090: hold money for admin when a lesson stops after it started.
--
-- Rollback notes: see src/lib/db/__tests__/booking-money-admin-hold-migration.test.ts

-- ---------------------------------------------------------------------------
-- 1) Queue table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_admin_money_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('cancel_after_start', 'attendance_review', 'lesson_report')),
  review_id uuid NULL REFERENCES public.online_session_admin_reviews(id) ON DELETE SET NULL,
  report_id uuid NULL REFERENCES public.online_lesson_issue_reports(id) ON DELETE SET NULL,
  cancellation_id uuid NULL REFERENCES public.booking_cancellations(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  outcome text NULL CHECK (outcome IS NULL OR outcome IN ('customer', 'provider', 'split')),
  customer_amount numeric(12, 2) NULL,
  provider_amount numeric(12, 2) NULL,
  decided_at timestamptz NULL,
  decided_by uuid NULL,
  decision_note text NULL,
  decision_key text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS booking_admin_money_holds_one_open_per_booking
  ON public.booking_admin_money_holds (booking_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS booking_admin_money_holds_status_created
  ON public.booking_admin_money_holds (status, created_at DESC);

CREATE INDEX IF NOT EXISTS booking_admin_money_holds_review_id_idx
  ON public.booking_admin_money_holds (review_id);

CREATE INDEX IF NOT EXISTS booking_admin_money_holds_report_id_idx
  ON public.booking_admin_money_holds (report_id);

CREATE INDEX IF NOT EXISTS booking_admin_money_holds_cancellation_id_idx
  ON public.booking_admin_money_holds (cancellation_id);

ALTER TABLE public.booking_admin_money_holds ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS booking_admin_money_holds_admin_read ON public.booking_admin_money_holds;
CREATE POLICY booking_admin_money_holds_admin_read
  ON public.booking_admin_money_holds FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

-- ---------------------------------------------------------------------------
-- 2) When has the service started? (online: #1086 rule; in-home: start_at)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.booking_service_started(p_booking_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF COALESCE(v_booking.service_mode, 'in_person') = 'online' THEN
    IF v_now >= v_booking.start_at THEN
      RETURN true;
    END IF;
    RETURN public.online_session_participant_present_in_lesson_window(p_booking_id, 'customer')
      AND public.online_session_participant_present_in_lesson_window(p_booking_id, 'provider');
  END IF;
  RETURN v_now >= v_booking.start_at;
END;
$$;

REVOKE ALL ON FUNCTION public.booking_service_started(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_service_started(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 3) Open / ensure a hold row
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_booking_admin_money_hold(
  p_booking_id uuid,
  p_source text,
  p_ref_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_open uuid;
  v_id uuid;
  v_review uuid;
  v_report uuid;
  v_cancel uuid;
BEGIN
  IF NOT public.booking_money_held(p_booking_id) THEN
    RETURN NULL;
  END IF;

  SELECT h.id INTO v_open
  FROM public.booking_admin_money_holds h
  WHERE h.booking_id = p_booking_id AND h.status = 'open'
  LIMIT 1;
  IF v_open IS NOT NULL THEN
    RETURN v_open;
  END IF;

  IF p_source = 'attendance_review' THEN
    v_review := p_ref_id;
  ELSIF p_source = 'lesson_report' THEN
    v_report := p_ref_id;
  ELSIF p_source = 'cancel_after_start' THEN
    SELECT c.id INTO v_cancel
    FROM public.booking_cancellations c
    WHERE c.booking_id = p_booking_id
    ORDER BY c.cancelled_at DESC
    LIMIT 1;
  END IF;

  INSERT INTO public.booking_admin_money_holds (
    booking_id, source, review_id, report_id, cancellation_id
  ) VALUES (
    p_booking_id, p_source, v_review, v_report, v_cancel
  )
  RETURNING id INTO v_id;

  PERFORM public.admin_notify_money_hold_opened(p_booking_id);

  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  UPDATE public.payments
  SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('held_money_pending', true)
  WHERE booking_id = p_booking_id
    AND status = 'captured';
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_booking_admin_money_hold(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_booking_admin_money_hold(uuid, text, uuid) TO service_role;

-- Lightweight notifier hook (implemented below after notifications helper exists).
CREATE OR REPLACE FUNCTION public.admin_notify_money_hold_opened(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.enqueue_admin_email('booking_money_hold', jsonb_build_object('booking_id', p_booking_id));
EXCEPTION WHEN undefined_function THEN
  -- Older environments without enqueue_admin_email: non-blocking.
  NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_notify_money_hold_opened(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_notify_money_hold_opened(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.booking_admin_money_hold_open(p_booking_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.booking_admin_money_holds h
    WHERE h.booking_id = p_booking_id AND h.status = 'open'
  );
$$;

REVOKE ALL ON FUNCTION public.booking_admin_money_hold_open(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_admin_money_hold_open(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 4) Admin decision (customer / provider / split)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_decide_booking_held_money(
  p_hold_id uuid,
  p_outcome text,
  p_customer_amount numeric,
  p_provider_amount numeric,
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
  v_hold public.booking_admin_money_holds%ROWTYPE;
  v_b public.bookings%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_held numeric;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_key text;
  v_existing jsonb;
  v_customer numeric := COALESCE(p_customer_amount, 0);
  v_provider numeric := COALESCE(p_provider_amount, 0);
  v_platform numeric;
  v_entry_id uuid;
  v_provider_net numeric;
  v_idem text;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'HELD_MONEY_REASON_REQUIRED: A reason is required.' USING ERRCODE = '23514';
  END IF;
  IF NULLIF(btrim(COALESCE(p_idempotency_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'HELD_MONEY_KEY_REQUIRED: An idempotency key is required.' USING ERRCODE = '23514';
  END IF;
  IF p_outcome NOT IN ('customer', 'provider', 'split') THEN
    RAISE EXCEPTION 'HELD_MONEY_OUTCOME_INVALID' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_hold FROM public.booking_admin_money_holds WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'HELD_MONEY_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  v_key := 'held_money:' || p_hold_id::text || ':' || btrim(p_idempotency_key);
  IF v_hold.status = 'resolved' THEN
    IF v_hold.decision_key = v_key THEN
      RETURN jsonb_build_object('replayed', true, 'hold_id', p_hold_id);
    END IF;
    RAISE EXCEPTION 'HELD_MONEY_ALREADY_RESOLVED: This hold was already settled.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = v_hold.booking_id;
  PERFORM public.lock_customer_debts(v_b.customer_id);
  PERFORM public.lock_customer_wallet(v_b.customer_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_ledger_booking:' || v_hold.booking_id::text, 0));

  SELECT * INTO v_pay
  FROM public.payments pay
  WHERE pay.booking_id = v_hold.booking_id
    AND pay.status = 'captured'
  ORDER BY pay.captured_at DESC NULLS LAST, pay.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'HELD_MONEY_NO_PAYMENT' USING ERRCODE = '23514';
  END IF;

  IF public.payment_gateway_refund_unknown(v_pay) THEN
    RAISE EXCEPTION 'HELD_MONEY_BLOCKED:card_refund_unknown' USING ERRCODE = '23514';
  END IF;

  v_held := public.payment_held_after_card_refund(v_pay);
  IF v_held <= 0 THEN
    RAISE EXCEPTION 'HELD_MONEY_NOTHING_HELD' USING ERRCODE = '23514';
  END IF;

  v_provider_net := COALESCE(v_b.price_provider_net, 0);

  IF p_outcome = 'customer' THEN
    IF p_customer_amount IS NOT NULL AND p_customer_amount > v_held + 0.009 THEN
      RAISE EXCEPTION 'HELD_MONEY_TOO_HIGH: At most % can be settled.', v_held USING ERRCODE = '23514';
    END IF;
    v_customer := v_held;
    v_provider := 0;
  ELSIF p_outcome = 'provider' THEN
    v_customer := 0;
    v_provider := v_held;
  ELSE
    IF v_customer < 0 OR v_provider < 0 OR v_customer + v_provider <= 0 THEN
      RAISE EXCEPTION 'HELD_MONEY_SPLIT_INVALID' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_customer + v_provider > v_held + 0.009 THEN
    RAISE EXCEPTION 'HELD_MONEY_TOO_HIGH: At most % can be settled.', v_held USING ERRCODE = '23514';
  END IF;

  v_idem := 'held_money_decision:' || p_hold_id::text;
  IF EXISTS (
    SELECT 1 FROM public.customer_wallet_entries e WHERE e.idempotency_key = v_idem
  ) THEN
    RETURN jsonb_build_object('replayed', true, 'hold_id', p_hold_id);
  END IF;

  IF v_customer > 0 THEN
    v_entry_id := public.customer_wallet_insert_entry(
      v_b.customer_id,
      'credit',
      v_customer,
      'admin_lesson_refund',
      v_b.id,
      v_pay.id,
      v_admin,
      v_idem,
      jsonb_build_object('held_money_hold_id', p_hold_id, 'outcome', p_outcome)
    );
  END IF;

  IF v_provider > 0 AND v_provider_net > 0 THEN
    v_platform := ROUND(v_provider * (GREATEST(v_b.price_total - v_provider_net, 0) / NULLIF(v_b.price_total, 0)), 2);
    v_provider := GREATEST(v_provider - v_platform, 0);
    IF v_provider > 0 THEN
      PERFORM public.ledger_insert_entry(
        v_b.provider_id,
        v_b.id,
        'online_provider_share',
        'credit',
        v_provider,
        COALESCE(v_pay.payment_method_code, v_pay.payment_method_type),
        v_note,
        v_admin,
        NULL
      );
    END IF;
    IF v_platform > 0 THEN
      PERFORM public.ledger_insert_entry(
        v_b.provider_id,
        v_b.id,
        'cash_collected_platform_share',
        'debit',
        v_platform,
        COALESCE(v_pay.payment_method_code, v_pay.payment_method_type),
        v_note,
        v_admin,
        NULL
      );
    END IF;
  END IF;

  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  UPDATE public.payments
  SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
    'held_money_settled', true,
    'held_money_pending', false,
    'held_money_settled_at', now(),
    'held_money_outcome', p_outcome,
    'held_money_customer', v_customer,
    'held_money_provider', v_provider
  )
  WHERE id = v_pay.id;
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  UPDATE public.booking_admin_money_holds
  SET status = 'resolved',
      outcome = p_outcome,
      customer_amount = v_customer,
      provider_amount = v_provider,
      decided_at = now(),
      decided_by = v_admin,
      decision_note = v_note,
      decision_key = v_key
  WHERE id = p_hold_id;

  UPDATE public.online_session_admin_reviews
  SET status = 'resolved', resolved_at = now()
  WHERE booking_id = v_hold.booking_id AND status = 'open';

  PERFORM public.online_lesson_release_payout_hold(v_hold.booking_id, false);

  RETURN jsonb_build_object(
    'hold_id', p_hold_id,
    'outcome', p_outcome,
    'customer_amount', v_customer,
    'provider_amount', v_provider,
    'wallet_entry_id', v_entry_id,
    'replayed', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_decide_booking_held_money(uuid, text, numeric, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_decide_booking_held_money(uuid, text, numeric, numeric, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5) credit_customer_wallet_customer_cancelled — before-start refunds always (PO 2 Jan)
-- ---------------------------------------------------------------------------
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
  v_cancel RECORD;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT c.cancelled_by_role, c.cancellation_fee INTO v_cancel
  FROM public.booking_cancellations c
  WHERE c.booking_id = p_booking_id
  ORDER BY c.cancelled_at DESC
  LIMIT 1;
  IF v_booking.status::text <> 'cancelled' OR COALESCE(v_cancel.cancelled_by_role, '') <> 'customer' THEN
    RETURN NULL;
  END IF;

  IF public.booking_service_started(p_booking_id) THEN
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

  IF public.payment_gateway_refund_unknown(v_pay) THEN
    RETURN NULL;
  END IF;

  v_method := COALESCE(v_pay.payment_method_code, v_pay.payment_method_type);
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

-- ---------------------------------------------------------------------------
-- 6) cancel_booking — hold after start; before start always try customer refund
-- ---------------------------------------------------------------------------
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
  v_online boolean;
  v_started boolean;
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

  v_online := COALESCE(v_booking.service_mode, 'in_person') = 'online';
  IF v_online AND v_role <> 'admin' AND v_booking.status::text = 'confirmed' THEN
    PERFORM public.assert_online_lesson_modification_allowed(p_booking_id);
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

  v_started := public.booking_service_started(p_booking_id);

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
    PERFORM public.restore_customer_wallet_checkout_debit(p_booking_id);
  ELSIF v_started AND v_role <> 'admin' THEN
    PERFORM public.ensure_booking_admin_money_hold(p_booking_id, 'cancel_after_start', NULL);
  ELSIF v_role = 'provider' THEN
    PERFORM public.credit_customer_wallet_provider_cancelled(p_booking_id);
  ELSIF v_role = 'customer' THEN
    PERFORM public.credit_customer_wallet_customer_cancelled(p_booking_id);
  END IF;

  IF v_online THEN
    PERFORM public.famy_invoke_online_session_room_close(p_booking_id);
  END IF;

  RETURN v_cancellation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_booking(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_booking(uuid, uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7) Block ledger payout while a hold is open (from 20261212200000_round7)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ledger_apply_booking_shares(p_booking_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_cutoff timestamptz;
  v_platform_share numeric;
  v_pay public.payments%ROWTYPE;
  v_carried numeric;
  v_promo_subsidy numeric;
  v_promo_key text := 'promo_subsidy:' || p_booking_id::text;
  v_wallet numeric;
  v_wallet_key text := 'wallet_checkout:' || p_booking_id::text;
  v_prev_key text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_ledger_booking:' || p_booking_id::text, 0));
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR v_booking.status IS DISTINCT FROM 'completed' THEN
    RETURN;
  END IF;

  IF v_booking.provider_payout_held
     OR public.booking_admin_money_hold_open(p_booking_id)
     OR EXISTS (
       SELECT 1 FROM public.online_lesson_issue_reports r
       WHERE r.booking_id = p_booking_id AND r.status = 'open'
     )
     OR public.booking_paymob_money_flag_open(p_booking_id) THEN
    RETURN;
  END IF;

  SELECT * INTO v_pay
  FROM public.payments
  WHERE booking_id = p_booking_id
  ORDER BY CASE WHEN status = 'captured' THEN 0 ELSE 1 END, created_at DESC
  LIMIT 1;

  IF FOUND AND v_booking.carried_fees_amount > 0 THEN
    IF COALESCE(v_pay.payment_method_type, '') = 'cash' THEN
      v_carried := public.settle_carried_fees(p_booking_id, 'cash', NULL);
      IF v_carried > 0 THEN
        PERFORM public.ledger_insert_entry(
          v_booking.provider_id, p_booking_id, 'carried_fee_collected', 'debit',
          v_carried, 'cash', NULL, NULL, NULL
        );
      END IF;
    ELSIF v_pay.status = 'captured'
          AND COALESCE(v_pay.payment_method_type, '') IN ('online', 'manual_transfer') THEN
      PERFORM public.settle_carried_fees(
        p_booking_id, COALESCE(v_pay.payment_method_code, v_pay.payment_method_type), NULL
      );
    END IF;
  END IF;

  IF v_booking.price_provider_net IS NULL THEN
    RETURN;
  END IF;

  SELECT s.ledger_auto_from INTO v_cutoff FROM public.provider_settlement_settings() s;
  IF v_booking.completed_at IS NULL OR v_booking.completed_at < v_cutoff THEN
    RETURN;
  END IF;

  v_platform_share := GREATEST(COALESCE(v_booking.price_total, 0) - COALESCE(v_booking.price_provider_net, 0), 0);

  IF v_pay.id IS NULL THEN
    RETURN;
  END IF;

  IF COALESCE(v_pay.payment_method_type, '') = 'cash' THEN
    IF v_platform_share > 0 THEN
      PERFORM public.ledger_insert_entry(
        v_booking.provider_id, p_booking_id, 'cash_collected_platform_share', 'debit',
        v_platform_share, 'cash', NULL, NULL, NULL
      );
    END IF;
    v_promo_subsidy := LEAST(
      GREATEST(COALESCE(v_booking.price_provider_net, 0) - COALESCE(v_booking.price_total, 0), 0),
      GREATEST(COALESCE(v_booking.price_discount, 0), 0)
    );
    IF v_promo_subsidy > 0 AND NOT EXISTS (
      SELECT 1 FROM public.provider_ledger_entries e
      WHERE e.booking_id = p_booking_id
        AND e.kind = 'adjustment'
        AND e.direction = 'credit'
        AND e.note = v_promo_key
    ) THEN
      PERFORM public.ledger_insert_entry(
        v_booking.provider_id, p_booking_id, 'adjustment', 'credit',
        v_promo_subsidy, NULL, v_promo_key, NULL, NULL
      );
    END IF;
    SELECT e.amount INTO v_wallet
    FROM public.customer_wallet_entries e
    WHERE e.idempotency_key = 'checkout_spend:' || v_pay.id::text
      AND e.direction = 'debit';
    IF COALESCE(v_wallet, 0) > 0
       AND COALESCE((v_pay.metadata->>'wallet_checkout_released')::numeric, 0) <= 0.009
       AND NOT EXISTS (
         SELECT 1 FROM public.customer_wallet_entries r
         WHERE r.idempotency_key = 'checkout_release:' || v_pay.id::text
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.provider_ledger_entries e
         WHERE e.booking_id = p_booking_id
           AND e.kind = 'adjustment'
           AND e.direction = 'credit'
           AND (e.note = v_wallet_key OR e.idempotency_key = v_wallet_key)
       ) THEN
      v_prev_key := current_setting('app.ledger_idempotency_key', true);
      PERFORM set_config('app.ledger_idempotency_key', v_wallet_key, true);
      PERFORM public.ledger_insert_entry(
        v_booking.provider_id, p_booking_id, 'adjustment', 'credit',
        v_wallet, NULL, v_wallet_key, NULL, NULL
      );
      PERFORM set_config('app.ledger_idempotency_key', COALESCE(v_prev_key, ''), true);
    END IF;
    IF v_pay.status IS DISTINCT FROM 'captured' THEN
      PERFORM set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments
      SET status = 'captured', captured_at = COALESCE(captured_at, now())
      WHERE id = v_pay.id AND status IS DISTINCT FROM 'captured';
      PERFORM set_config('app.ledger_internal_capture', 'off', true);
    END IF;
  ELSIF v_pay.status = 'captured'
        AND COALESCE(v_pay.payment_method_type, '') IN ('online', 'manual_transfer')
        AND COALESCE(v_booking.price_provider_net, 0) > 0 THEN
    PERFORM public.ledger_insert_entry(
      v_booking.provider_id, p_booking_id, 'online_provider_share', 'credit',
      v_booking.price_provider_net,
      COALESCE(v_pay.payment_method_code, v_pay.payment_method_type), NULL, NULL, NULL
    );
  END IF;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8) Attendance review + lesson report open a hold
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_online_session_admin_review(
  p_booking_id uuid,
  p_reason text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.online_session_admin_reviews r
    WHERE r.booking_id = p_booking_id AND r.status = 'open'
  ) THEN
    RETURN;
  END IF;
  INSERT INTO public.online_session_admin_reviews (booking_id, reason, metadata)
  VALUES (p_booking_id, p_reason, COALESCE(p_metadata, '{}'::jsonb))
  RETURNING id INTO v_id;
  UPDATE public.payments
  SET needs_admin_review = true
  WHERE booking_id = p_booking_id
    AND status IN ('captured', 'pending_review');
  IF public.booking_money_held(p_booking_id) THEN
    PERFORM public.ensure_booking_admin_money_hold(p_booking_id, 'attendance_review', v_id);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.open_online_session_admin_review(uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_online_session_admin_review(uuid, text, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_resolve_online_session_review(
  p_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_review public.online_session_admin_reviews%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid review status.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_review
  FROM public.online_session_admin_reviews r
  WHERE r.id = p_id AND r.status = 'open'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open online session review not found.' USING ERRCODE = '42501';
  END IF;

  IF public.booking_money_held(v_review.booking_id)
     AND public.booking_admin_money_hold_open(v_review.booking_id) THEN
    RAISE EXCEPTION 'HELD_MONEY_DECISION_REQUIRED: Settle the held money before closing this review.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.online_session_admin_reviews r
  SET
    status = p_status,
    resolved_at = now()
  WHERE r.id = p_id
    AND r.status = 'open';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open online session review not found.' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_online_session_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_online_session_review(uuid, text) TO authenticated;