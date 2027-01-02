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

CREATE OR REPLACE FUNCTION public.booking_cancelled_after_service_start(p_booking_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_cancelled_at timestamptz;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR v_booking.status::text <> 'cancelled' THEN
    RETURN false;
  END IF;

  SELECT c.cancelled_at INTO v_cancelled_at
  FROM public.booking_cancellations c
  WHERE c.booking_id = p_booking_id
  ORDER BY c.cancelled_at DESC NULLS LAST
  LIMIT 1;

  IF v_cancelled_at IS NULL THEN
    RETURN false;
  END IF;

  IF v_cancelled_at >= v_booking.start_at THEN
    RETURN true;
  END IF;

  IF COALESCE(v_booking.service_mode, 'in_person') = 'online' THEN
    RETURN public.online_session_participant_present_in_lesson_window(p_booking_id, 'customer')
      AND public.online_session_participant_present_in_lesson_window(p_booking_id, 'provider');
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.booking_cancelled_after_service_start(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_cancelled_after_service_start(uuid) TO service_role;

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

  IF p_source IN ('attendance_review', 'lesson_report')
     AND EXISTS (
       SELECT 1
       FROM public.provider_ledger_entries e
       WHERE e.booking_id = p_booking_id
         AND e.kind = 'online_provider_share'
         AND e.direction = 'credit'
     ) THEN
    RETURN NULL;
  END IF;

  -- Only queue when captured money exists; pending_review transfers are not decidable yet (#1090).
  IF NOT EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.booking_id = p_booking_id
      AND p.status = 'captured'
      AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
      AND public.payment_held_after_card_refund(p) > 0.009
  ) THEN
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
DECLARE
  v_admin uuid;
  v_code text;
BEGIN
  SELECT upper(replace(left(b.id::text, 8), '-', '')) INTO v_code
  FROM public.bookings b WHERE b.id = p_booking_id;

  FOR v_admin IN
    SELECT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin'::public.app_role
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = v_admin AND n.booking_id = p_booking_id AND n.type = 'booking_money_hold'
    ) THEN
      CONTINUE;
    END IF;
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_admin,
      'booking_money_hold',
      'booking',
      'Held booking money needs a decision',
      'A booking needs an admin money decision.',
      'Held booking money needs a decision',
      'مبلغ معلق يحتاج قرارا',
      'A booking needs an admin money decision.',
      'حجز فيه مبلغ معلق يحتاج قرارا من الإدارة',
      jsonb_build_object('booking_id', p_booking_id, 'booking_code', v_code),
      '/admin/bookings#held-money-queue',
      p_booking_id
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_notify_money_hold_opened(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_notify_money_hold_opened(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_notify_held_money_decided(
  p_booking_id uuid,
  p_outcome text,
  p_customer numeric,
  p_provider numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_b public.bookings%ROWTYPE;
  v_provider_user uuid;
  v_amt_c text;
  v_amt_p text;
  v_body_c_en text;
  v_body_c_ar text;
  v_body_p_en text;
  v_body_p_ar text;
BEGIN
  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_b.provider_id;
  v_amt_c := trim(to_char(COALESCE(p_customer, 0), 'FM999999990.##'));
  v_amt_p := trim(to_char(COALESCE(p_provider, 0), 'FM999999990.##'));

  IF p_outcome = 'customer' THEN
    IF p_customer > 0 THEN
      v_body_c_en := 'After review, Famy added ' || v_amt_c || ' EGP to your wallet.';
      v_body_c_ar := 'بعد مراجعة فامي أعدنا ' || v_amt_c || ' ج.م إلى محفظتك';
    ELSE
      v_body_c_en := 'After review, Famy refunded the full amount to you.';
      v_body_c_ar := 'بعد مراجعة فامي تقرر رد المبلغ كاملا للعميل';
    END IF;
  ELSIF p_outcome = 'provider' THEN
    v_body_c_en := 'After review, Famy paid the provider.';
    v_body_c_ar := 'بعد مراجعة فامي تقرر دفع المبلغ لمقدم الخدمة';
  ELSE
    IF p_customer > 0 THEN
      v_body_c_en := 'After review, Famy added ' || v_amt_c || ' EGP to your wallet.';
      v_body_c_ar := 'بعد مراجعة فامي أعدنا ' || v_amt_c || ' ج.م إلى محفظتك';
    ELSE
      v_body_c_en := 'After review, Famy paid the provider.';
      v_body_c_ar := 'بعد مراجعة فامي تقرر دفع المبلغ لمقدم الخدمة';
    END IF;
  END IF;

  INSERT INTO public.notifications (
    user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
    payload, deep_link, booking_id
  ) VALUES (
    v_b.customer_id,
    'held_money_decided',
    'booking',
    'Booking money decision',
    v_body_c_en,
    'Booking money decision',
    'قرار بشأن المبلغ المعلق',
    v_body_c_en,
    v_body_c_ar,
    jsonb_build_object('outcome', p_outcome, 'customer_amount', p_customer, 'provider_amount', p_provider),
    CASE WHEN p_customer > 0 THEN '/wallet' ELSE '/booking/' || p_booking_id::text END,
    p_booking_id
  );

  IF v_provider_user IS NOT NULL THEN
    IF p_outcome = 'provider' OR (p_outcome = 'split' AND p_provider > 0) THEN
      IF p_provider > 0 THEN
        v_body_p_en := 'After review, Famy added ' || v_amt_p || ' EGP to your earnings.';
        v_body_p_ar := 'بعد مراجعة فامي أضيف ' || v_amt_p || ' ج.م إلى رصيدك';
      ELSE
        v_body_p_en := 'After review, Famy paid your share for this booking.';
        v_body_p_ar := 'بعد مراجعة فامي تقرر دفع المبلغ لمقدم الخدمة';
      END IF;
    ELSE
      v_body_p_en := 'After review, Famy refunded the full amount to the customer.';
      v_body_p_ar := 'بعد مراجعة فامي تقرر رد المبلغ كاملا للعميل';
    END IF;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_provider_user,
      'held_money_decided',
      'booking',
      'Booking money decision',
      v_body_p_en,
      'Booking money decision',
      'قرار بشأن المبلغ المعلق',
      v_body_p_en,
      v_body_p_ar,
      jsonb_build_object('outcome', p_outcome, 'customer_amount', p_customer, 'provider_amount', p_provider),
      '/pro/earnings',
      p_booking_id
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_notify_held_money_decided(uuid, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_notify_held_money_decided(uuid, text, numeric, numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.booking_admin_decidable_amount(p_booking_id uuid)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_held numeric := 0;
  v_carried numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(public.payment_held_after_card_refund(p), 0) INTO v_held
  FROM public.payments p
  WHERE p.booking_id = p_booking_id
    AND p.status = 'captured'
    AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
  ORDER BY p.captured_at DESC NULLS LAST, p.created_at DESC
  LIMIT 1;

  SELECT COALESCE(b.carried_fees_amount, 0) INTO v_carried
  FROM public.bookings b
  WHERE b.id = p_booking_id;

  RETURN GREATEST(v_held - LEAST(v_carried, v_held), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.booking_admin_decidable_amount(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_admin_decidable_amount(uuid) TO authenticated, service_role;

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
  v_customer_gross numeric := COALESCE(p_customer_amount, 0);
  v_provider_gross numeric := COALESCE(p_provider_amount, 0);
  v_customer_credit numeric := 0;
  v_provider_ledger numeric := 0;
  v_platform_keeps numeric := 0;
  v_entry_id uuid;
  v_provider_net numeric;
  v_idem text;
  v_method text;
  v_carried numeric := 0;
  v_pool numeric := 0;
  v_wallet_already numeric := 0;
  v_ledger_id uuid;
  v_booking_id uuid;
  v_promo_key text;
  v_promo_subsidy numeric := 0;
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

  SELECT h.booking_id INTO v_booking_id
  FROM public.booking_admin_money_holds h
  WHERE h.id = p_hold_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'HELD_MONEY_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = v_booking_id FOR UPDATE;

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
    RAISE EXCEPTION 'HELD_MONEY_NO_PAYMENT: Confirm the transfer receipt before settling this hold.'
      USING ERRCODE = '23514';
  END IF;

  IF public.payment_gateway_refund_unknown(v_pay) THEN
    RAISE EXCEPTION 'HELD_MONEY_BLOCKED:card_refund_unknown' USING ERRCODE = '23514';
  END IF;

  v_held := public.payment_held_after_card_refund(v_pay);
  IF v_held <= 0 THEN
    RAISE EXCEPTION 'HELD_MONEY_NOTHING_HELD' USING ERRCODE = '23514';
  END IF;

  v_provider_net := COALESCE(v_b.price_provider_net, 0);
  IF v_b.price_total IS NULL OR v_b.price_total <= 0 THEN
    RAISE EXCEPTION 'HELD_MONEY_BOOKING_PRICING: Booking price is missing.' USING ERRCODE = '23514';
  END IF;

  v_method := COALESCE(v_pay.payment_method_code, v_pay.payment_method_type);
  v_carried := LEAST(COALESCE(v_b.carried_fees_amount, 0), v_held);
  IF v_carried > 0 THEN
    v_carried := public.settle_carried_fees(v_b.id, v_method, v_admin);
    IF v_carried <= 0 THEN
      RAISE EXCEPTION 'HELD_MONEY_CARRIED_FEES: Carried fees could not be settled for this booking.' USING ERRCODE = '23514';
    END IF;
    v_carried := LEAST(v_carried, v_held);
  END IF;
  v_pool := GREATEST(v_held - v_carried, 0);

  IF p_outcome = 'customer' THEN
    v_customer_gross := v_pool;
    v_provider_gross := 0;
  ELSIF p_outcome = 'provider' THEN
    v_customer_gross := 0;
    v_provider_gross := v_pool;
  ELSE
    IF v_customer_gross < 0 OR v_provider_gross < 0 OR v_customer_gross + v_provider_gross <= 0 THEN
      RAISE EXCEPTION 'HELD_MONEY_SPLIT_INVALID' USING ERRCODE = '23514';
    END IF;
    IF abs((v_customer_gross + v_provider_gross) - v_pool) > 0.009 THEN
      RAISE EXCEPTION 'HELD_MONEY_SPLIT_MUST_EQUAL_HELD: Customer and provider parts must equal the settled amount (%).', v_pool
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_customer_gross + v_provider_gross > v_pool + 0.009 THEN
    RAISE EXCEPTION 'HELD_MONEY_TOO_HIGH: At most % can be settled.', v_pool USING ERRCODE = '23514';
  END IF;

  IF v_provider_gross > 0 AND v_provider_net <= 0 THEN
    RAISE EXCEPTION 'HELD_MONEY_PROVIDER_NET_REQUIRED: Provider share is missing for this booking.' USING ERRCODE = '23514';
  END IF;

  v_idem := 'held_money_decision:' || p_hold_id::text;
  IF EXISTS (
    SELECT 1 FROM public.customer_wallet_entries e WHERE e.idempotency_key = v_idem
  ) THEN
    RETURN jsonb_build_object('replayed', true, 'hold_id', p_hold_id);
  END IF;

  IF p_outcome = 'customer' THEN
    v_customer_credit := v_pool;
    v_provider_ledger := 0;
    v_platform_keeps := 0;
  ELSE
    v_customer_credit := v_customer_gross;
    v_provider_ledger := ROUND(
      v_provider_gross * (v_provider_net / NULLIF(v_b.price_total, 0)),
      2
    );
    v_platform_keeps := GREATEST(v_provider_gross - v_provider_ledger, 0);
  END IF;

  PERFORM set_config('app.audit_reason', v_note, true);

  IF v_customer_credit > 0 THEN
    v_entry_id := public.customer_wallet_insert_entry(
      v_b.customer_id,
      'credit',
      v_customer_credit,
      'admin_lesson_refund',
      v_b.id,
      v_pay.id,
      v_admin,
      v_idem,
      jsonb_build_object('held_money_hold_id', p_hold_id, 'outcome', p_outcome)
    );
  END IF;

  IF v_provider_ledger > 0 THEN
    v_ledger_id := public.ledger_insert_entry(
      v_b.provider_id,
      v_b.id,
      'online_provider_share',
      'credit',
      v_provider_ledger,
      v_method,
      v_note,
      v_admin,
      NULL
    );
    IF v_ledger_id IS NULL THEN
      RAISE EXCEPTION 'LEDGER_IDEMPOTENCY_CONFLICT: The provider share could not be recorded.' USING ERRCODE = '23505';
    END IF;
    v_promo_subsidy := GREATEST(v_provider_ledger - v_provider_gross, 0);
    IF v_promo_subsidy > 0.009 THEN
      v_promo_key := 'promo_subsidy:' || v_b.id::text;
      PERFORM public.ledger_insert_entry(
        v_b.provider_id,
        v_b.id,
        'adjustment',
        'credit',
        ROUND(v_promo_subsidy, 2),
        v_method,
        v_promo_key,
        v_admin,
        NULL
      );
    END IF;
  END IF;

  PERFORM public.release_unheld_carried_fees(v_b.id);

  v_wallet_already := COALESCE((v_pay.metadata->>'wallet_refunded_total')::numeric, 0);
  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  UPDATE public.payments
  SET status = CASE
        WHEN v_customer_gross >= v_pool - 0.009 AND v_provider_gross <= 0.009 THEN 'refunded'::public.payment_status
        WHEN v_customer_credit > 0 AND v_provider_gross <= 0.009 THEN 'refunded'::public.payment_status
        ELSE status
      END,
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'held_money_settled', true,
        'held_money_pending', false,
        'held_money_settled_at', now(),
        'held_money_outcome', p_outcome,
        'held_money_customer', v_customer_credit,
        'held_money_provider_ledger', v_provider_ledger,
        'held_money_platform_kept', v_platform_keeps,
        'refund_settled_via_wallet', (v_customer_credit > 0),
        'wallet_refund_settled', (v_customer_credit > 0),
        'wallet_refunded_total', v_wallet_already + v_customer_credit,
        'carried_fees_settled', v_carried
      )
  WHERE id = v_pay.id;
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);
  PERFORM set_config('app.ledger_internal_capture', 'off', true);

  UPDATE public.booking_admin_money_holds
  SET status = 'resolved',
      outcome = p_outcome,
      customer_amount = v_customer_credit,
      provider_amount = v_provider_ledger,
      decided_at = now(),
      decided_by = v_admin,
      decision_note = v_note,
      decision_key = v_key
  WHERE id = p_hold_id;

  UPDATE public.online_session_admin_reviews
  SET status = 'resolved', resolved_at = now()
  WHERE booking_id = v_hold.booking_id AND status = 'open';

  IF v_hold.source = 'lesson_report' THEN
    UPDATE public.online_lesson_issue_reports
    SET status = 'resolved',
        admin_notes = v_note,
        resolved_at = now(),
        resolved_by = v_admin
    WHERE booking_id = v_hold.booking_id AND status = 'open';
  END IF;

  UPDATE public.bookings
  SET provider_payout_held = false
  WHERE id = v_hold.booking_id AND provider_payout_held IS TRUE;

  PERFORM public.admin_notify_held_money_decided(v_hold.booking_id, p_outcome, v_customer_credit, v_provider_ledger);

  RETURN jsonb_build_object(
    'hold_id', p_hold_id,
    'outcome', p_outcome,
    'customer_amount', v_customer_credit,
    'provider_amount', v_provider_ledger,
    'platform_keeps', v_platform_keeps,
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
    -- #516: nothing is held yet, so any wallet amount reserved for this
    -- booking's checkout goes back to the customer, whoever cancels.
    PERFORM public.restore_customer_wallet_checkout_debit(p_booking_id);
  ELSIF v_started THEN
    -- #1090: after the lesson started, captured money waits for admin (any role).
    PERFORM public.ensure_booking_admin_money_hold(p_booking_id, 'cancel_after_start', NULL);
  ELSIF v_role = 'provider' THEN
    PERFORM public.credit_customer_wallet_provider_cancelled(p_booking_id);
  ELSIF v_role = 'customer' THEN
  -- #1090 / PO 2 Jan: before start, paid customer cancels refund to wallet (all methods).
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
     OR EXISTS (
       SELECT 1 FROM public.booking_admin_money_holds h
       WHERE h.booking_id = p_booking_id
         AND h.status = 'open'
         AND h.source <> 'lesson_report'
     )
     OR EXISTS (
       SELECT 1 FROM public.booking_admin_money_holds h
       WHERE h.booking_id = p_booking_id
         AND h.status = 'resolved'
         AND h.outcome = 'customer'
         AND COALESCE(h.customer_amount, 0) > 0
     )
     OR EXISTS (
       SELECT 1 FROM public.payments p
       WHERE p.booking_id = p_booking_id
         AND COALESCE((p.metadata->>'held_money_settled')::boolean, false)
         AND COALESCE((p.metadata->>'held_money_customer')::numeric, 0) > 0
     )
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
  IF EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.booking_id = p_booking_id
      AND p.status = 'captured'
      AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
      AND public.payment_held_after_card_refund(p) > 0.009
  ) THEN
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

-- ---------------------------------------------------------------------------
-- 9) Refund paths blocked while / after held-money settlement (#1090 audit A2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_booking_refund_terms(p_booking_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_b public.bookings%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_pay_id uuid;
  v_funded numeric := 0;
  v_held numeric := 0;
  v_already numeric := 0;
  v_card_refunded numeric := 0;
  v_card_unknown boolean := false;
  v_fee numeric := 0;
  v_carried numeric := 0;
  v_mode text;
  v_max numeric := 0;
  v_blocked text;
BEGIN
  IF public.booking_admin_money_hold_blocks_parallel_refund(p_booking_id) THEN
    RETURN jsonb_build_object('blocked', 'held_money_pending', 'booking_id', p_booking_id);
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('blocked', 'booking_not_found');
  END IF;

  v_pay_id := public.admin_booking_funding_payment_id(p_booking_id);
  IF v_pay_id IS NOT NULL THEN
    SELECT * INTO v_pay FROM public.payments WHERE id = v_pay_id;
    IF COALESCE((v_pay.metadata->>'held_money_settled')::boolean, false) THEN
      RETURN jsonb_build_object('blocked', 'held_money_settled', 'booking_id', p_booking_id);
    END IF;
    v_funded := public.payment_checkout_funded_total(v_pay);
    v_card_refunded := public.payment_gateway_refunded_total(v_pay);
    v_held := public.payment_held_after_card_refund(v_pay);
    v_card_unknown := public.payment_gateway_refund_unknown(v_pay);
  END IF;

  IF v_b.status::text IN ('cancelled', 'no_show') THEN
    v_mode := 'cancelled';
  ELSIF v_b.status::text = 'completed' THEN
    v_mode := 'completed';
  ELSE
    v_mode := 'active';
  END IF;

  IF v_pay_id IS NULL THEN
    v_blocked := CASE
      WHEN EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.booking_id = p_booking_id AND p.status = 'refunded'
          AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
      ) THEN 'already_refunded'
      ELSE 'no_held_money'
    END;
  ELSIF v_mode = 'active' THEN
    v_blocked := 'booking_active';
  ELSIF v_mode = 'cancelled' THEN
    IF v_pay.status <> 'captured'
       OR COALESCE((v_pay.metadata->>'refund_settled_via_wallet')::boolean, false)
       OR COALESCE(v_pay.metadata->>'wallet_refund_settled', 'false') = 'true'
       OR EXISTS (
         SELECT 1 FROM public.customer_wallet_entries e
         WHERE e.payment_id = v_pay.id
           AND e.reason IN (
             'provider_cancelled', 'customer_cancelled_refund',
             'online_no_show_refund', 'admin_lesson_refund'
           )
       ) THEN
      v_blocked := 'already_refunded';
    ELSE
      v_carried := LEAST(COALESCE(v_b.carried_fees_amount, 0), v_held);
      IF EXISTS (SELECT 1 FROM public.customer_debts d WHERE d.booking_id = v_b.id AND d.status = 'paid') THEN
        v_fee := 0;
      ELSIF EXISTS (
        SELECT 1 FROM public.customer_debts d
        JOIN public.bookings cb ON cb.id = d.carried_booking_id
        WHERE d.booking_id = v_b.id AND d.status = 'open'
          AND cb.status::text NOT IN ('cancelled', 'no_show', 'completed')
      ) THEN
        v_fee := 0;
      ELSE
        v_fee := LEAST(COALESCE(public.booking_cancellation_fee(v_b.id), 0), v_held - v_carried);
      END IF;
      v_max := GREATEST(v_held - v_fee - v_carried, 0);
    END IF;
  ELSE
    v_already := COALESCE((v_pay.metadata->>'wallet_refunded_total')::numeric, 0);
    IF v_pay.status <> 'captured' THEN
      v_blocked := 'already_refunded';
    END IF;
    v_max := v_held;
  END IF;

  IF v_blocked IS NULL AND v_card_unknown THEN
    v_blocked := 'card_refund_unknown';
  END IF;
  IF v_blocked IS NULL AND v_max <= 0 THEN
    v_blocked := CASE WHEN v_card_refunded > 0 THEN 'refunded_to_card' ELSE 'nothing_left' END;
  END IF;

  RETURN jsonb_build_object(
    'booking_id', v_b.id,
    'customer_id', v_b.customer_id,
    'booking_status', v_b.status,
    'mode', v_mode,
    'payment_id', v_pay_id,
    'payment_status', v_pay.status,
    'payment_method_type', v_pay.payment_method_type,
    'funded_total', v_funded,
    'already_refunded', v_already,
    'card_refunded', v_card_refunded,
    'cancellation_fee', v_fee,
    'carried_fees', v_carried,
    'max_refundable', CASE WHEN v_blocked IS NULL THEN v_max ELSE 0 END,
    'blocked', v_blocked
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_booking_refund_terms(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_booking_refund_terms(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_record_payment_refund(
  p_payment_id uuid,
  p_reference text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pay public.payments%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_fee numeric;
  v_carried numeric;
  v_method text;
  v_customer_id uuid;
  v_funded numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF p_reference IS NULL OR btrim(p_reference) = '' THEN
    RAISE EXCEPTION 'Refund reference is required' USING ERRCODE = '23514';
  END IF;

  SELECT b.customer_id INTO v_customer_id
  FROM public.payments p
  JOIN public.bookings b ON b.id = p.booking_id
  WHERE p.id = p_payment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.lock_customer_debts(v_customer_id);

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  SELECT * INTO v_booking FROM public.bookings b WHERE b.id = v_pay.booking_id FOR UPDATE;

  IF public.booking_admin_money_hold_blocks_parallel_refund(v_booking.id) THEN
    RAISE EXCEPTION 'Refund blocked: held money pending admin decision.' USING ERRCODE = '23514';
  END IF;
  IF COALESCE((v_pay.metadata->>'held_money_settled')::boolean, false) THEN
    RAISE EXCEPTION 'Refund already settled via held-money decision.' USING ERRCODE = '23514';
  END IF;

  IF COALESCE((v_pay.metadata->>'refund_settled_via_wallet')::boolean, false)
     OR COALESCE(v_pay.metadata->>'wallet_refund_settled', 'false') = 'true' THEN
    RAISE EXCEPTION 'Refund already settled via customer wallet.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.customer_wallet_entries e
    WHERE e.payment_id = p_payment_id
      AND e.reason IN ('provider_cancelled', 'customer_cancelled_refund', 'admin_lesson_refund')
  ) THEN
    RAISE EXCEPTION 'Refund already settled via customer wallet.' USING ERRCODE = '23514';
  END IF;

  IF v_booking.status::text NOT IN ('cancelled', 'no_show') THEN
    RAISE EXCEPTION 'Refunds are recorded only for cancelled or no-show bookings' USING ERRCODE = '23514';
  END IF;
  IF NOT (
    v_pay.status = 'captured' AND COALESCE(v_pay.payment_method_type, '') IN ('online', 'manual_transfer')
  ) THEN
    RAISE EXCEPTION 'This payment has no money to refund' USING ERRCODE = '23514';
  END IF;
  v_method := COALESCE(v_pay.payment_method_code, v_pay.payment_method_type);
  v_funded := public.payment_checkout_funded_total(v_pay);

  v_carried := LEAST(public.settle_carried_fees(v_booking.id, v_method, auth.uid()), v_funded);

  v_fee := LEAST(public.booking_cancellation_fee(v_booking.id), v_funded - v_carried);
  IF EXISTS (SELECT 1 FROM public.customer_debts d WHERE d.booking_id = v_booking.id AND d.status = 'paid') THEN
    v_fee := 0;
  ELSIF EXISTS (
    SELECT 1 FROM public.customer_debts d
    JOIN public.bookings cb ON cb.id = d.carried_booking_id
    WHERE d.booking_id = v_booking.id AND d.status = 'open'
      AND cb.status::text NOT IN ('cancelled', 'no_show', 'completed')
  ) THEN
    v_fee := 0;
  ELSE
    UPDATE public.customer_debts
    SET status = 'waived', resolved_at = now(), resolved_by = auth.uid(),
        resolution_note = 'Deducted from the refund'
    WHERE booking_id = v_booking.id AND status = 'open';
  END IF;

  PERFORM set_config('app.audit_reason', 'Refund recorded: ' || btrim(p_reference), true);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  UPDATE public.payments
  SET status = CASE WHEN v_fee + v_carried > 0 THEN 'partially_refunded'::public.payment_status
                    ELSE 'refunded'::public.payment_status END,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'refund', jsonb_build_object(
          'reference', btrim(p_reference),
          'amount_refunded', v_funded - v_fee - v_carried,
          'cancellation_fee', v_fee,
          'carried_fees', v_carried,
          'funded_total', v_funded,
          'recorded_at', now(),
          'recorded_by', auth.uid(),
          'previous_status', v_pay.status
        )
      )
  WHERE id = p_payment_id;
  PERFORM set_config('app.ledger_internal_capture', 'off', true);

  IF v_fee > 0 THEN
    PERFORM public.ledger_insert_entry(
      v_booking.provider_id, v_booking.id, 'cancellation_fee_provider_share', 'credit', v_fee,
      v_method, NULL, auth.uid(), NULL
    );
  END IF;
  PERFORM public.release_unheld_carried_fees(v_booking.id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_payment_refund(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_payment_refund(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10) Lesson issue report opens admin money hold (#1090 B2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_online_lesson_issue(
  p_booking_id uuid,
  p_category text,
  p_description text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_booking public.bookings%ROWTYPE;
  v_role text;
  v_age integer;
  v_minor boolean := false;
  v_id uuid;
  v_credited numeric;
  v_hold_key text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR SHARE;
  IF NOT FOUND OR v_booking.service_mode IS DISTINCT FROM 'online' THEN
    RAISE EXCEPTION 'Not an online lesson booking.' USING ERRCODE = '23514';
  END IF;

  SELECT CASE
    WHEN v_booking.customer_id = v_uid THEN 'customer'
    WHEN EXISTS (
      SELECT 1 FROM public.providers p
      WHERE p.id = v_booking.provider_id AND p.profile_id = v_uid
    ) THEN 'provider'
    ELSE NULL
  END INTO v_role;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Forbidden.' USING ERRCODE = '42501';
  END IF;

  IF now() < v_booking.start_at - interval '10 minutes'
     OR now() > v_booking.end_at + interval '24 hours' THEN
    RAISE EXCEPTION 'Reporting is closed for this lesson window.' USING ERRCODE = '23514';
  END IF;

  IF p_category NOT IN ('absence', 'connection', 'behavior') THEN
    RAISE EXCEPTION 'Invalid report category.' USING ERRCODE = '23514';
  END IF;

  IF btrim(p_description) = '' OR length(btrim(p_description)) < 10 THEN
    RAISE EXCEPTION 'Description required.' USING ERRCODE = '23514';
  END IF;

  v_age := public.booking_online_age_years(v_booking.customer_id, v_booking.family_member_id);
  v_minor := v_age IS NOT NULL AND v_age < 18;

  SELECT r.id INTO v_id
  FROM public.online_lesson_issue_reports r
  WHERE r.booking_id = p_booking_id
    AND r.reported_by = v_uid
    AND r.status = 'open';

  IF v_id IS NULL THEN
    INSERT INTO public.online_lesson_issue_reports (
      booking_id, reported_by, reporter_role, category, description, priority, minor_involved
    ) VALUES (
      p_booking_id, v_uid, v_role, p_category, btrim(p_description),
      CASE WHEN v_minor THEN 'high' ELSE 'normal' END,
      v_minor
    )
    RETURNING id INTO v_id;
  END IF;

  IF v_id IS NOT NULL THEN
    UPDATE public.bookings
    SET provider_payout_held = true
    WHERE id = p_booking_id AND provider_payout_held IS NOT TRUE;

    IF v_booking.status = 'completed' THEN
      SELECT COALESCE(SUM(e.amount), 0) INTO v_credited
      FROM public.provider_ledger_entries e
      WHERE e.booking_id = p_booking_id
        AND e.kind = 'online_provider_share'
        AND e.direction = 'credit';

      v_hold_key := 'lesson_report_hold:' || p_booking_id::text;

      IF v_credited > 0 AND NOT EXISTS (
        SELECT 1 FROM public.provider_ledger_entries e
        WHERE e.booking_id = p_booking_id
          AND e.kind = 'adjustment'
          AND e.direction = 'debit'
          AND e.note = v_hold_key
      ) THEN
        PERFORM public.ledger_insert_entry(
          v_booking.provider_id,
          p_booking_id,
          'adjustment',
          'debit',
          v_credited,
          NULL,
          v_hold_key,
          NULL,
          NULL
        );
      END IF;
    END IF;

    -- Completed lessons: uphold / reject only (lesson_report payout hold), no admin money queue (#1090).
    IF v_booking.status IS DISTINCT FROM 'completed' THEN
      PERFORM public.ensure_booking_admin_money_hold(p_booking_id, 'lesson_report', v_id);
    END IF;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.report_online_lesson_issue(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_online_lesson_issue(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 11) Do not release payout / apply shares after held-money customer refund
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.online_lesson_release_payout_hold(
  p_booking_id uuid,
  p_report_rejected boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_b public.bookings%ROWTYPE;
  v_hold numeric;
  v_hold_key text := 'lesson_report_hold:' || p_booking_id::text;
  v_release_key text := 'lesson_report_release:' || p_booking_id::text;
BEGIN
  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_ledger_booking:' || p_booking_id::text, 0));
  IF v_b.provider_payout_held IS NOT TRUE THEN
    RETURN 'not_held';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.online_lesson_issue_reports r
    WHERE r.booking_id = p_booking_id AND r.status = 'open'
  ) THEN
    RETURN 'open_reports';
  END IF;

  IF NOT COALESCE(p_report_rejected, false)
     AND v_b.status = 'completed'
     AND (
       EXISTS (
         SELECT 1 FROM public.customer_wallet_entries w
         WHERE w.booking_id = p_booking_id
           AND w.direction = 'credit'
           AND w.reason IN ('online_no_show_refund')
       )
       OR EXISTS (
         SELECT 1 FROM public.payments p
         WHERE p.booking_id = p_booking_id
           AND p.status IN ('refunded', 'partially_refunded')
       )
       OR EXISTS (
         SELECT 1 FROM public.booking_admin_money_holds h
         WHERE h.booking_id = p_booking_id
           AND h.status = 'resolved'
           AND h.outcome = 'customer'
           AND COALESCE(h.customer_amount, 0) > 0
       )
     ) THEN
    RETURN 'kept_customer_refunded';
  END IF;

  PERFORM set_config('app.audit_reason', 'Lesson report closed: tutor payout hold released', true);
  UPDATE public.bookings
  SET provider_payout_held = false
  WHERE id = p_booking_id AND provider_payout_held IS TRUE;

  IF v_b.status <> 'completed' THEN
    RETURN 'released';
  END IF;

  SELECT COALESCE(SUM(e.amount), 0) INTO v_hold
  FROM public.provider_ledger_entries e
  WHERE e.booking_id = p_booking_id
    AND e.kind = 'adjustment'
    AND e.direction = 'debit'
    AND e.note = v_hold_key;

  IF v_hold > 0 AND NOT EXISTS (
    SELECT 1 FROM public.provider_ledger_entries e
    WHERE e.booking_id = p_booking_id
      AND e.kind = 'adjustment'
      AND e.direction = 'credit'
      AND e.note = v_release_key
  ) THEN
    PERFORM public.ledger_insert_entry(
      v_b.provider_id, p_booking_id, 'adjustment', 'credit', v_hold,
      NULL, v_release_key, NULL, NULL
    );
  END IF;

  -- Idempotent; applies the share when the report came before completion.
  PERFORM public.ledger_apply_booking_shares(p_booking_id);

  RETURN 'released';
END;
$$;

-- ---------------------------------------------------------------------------
-- 12) Lesson-report holds: parallel refund guard + sync with uphold/reject (#1090)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.booking_admin_money_hold_blocks_parallel_refund(p_booking_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.booking_admin_money_holds h
    WHERE h.booking_id = p_booking_id
      AND h.status = 'open'
      AND h.source <> 'lesson_report'
  );
$$;

REVOKE ALL ON FUNCTION public.booking_admin_money_hold_blocks_parallel_refund(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_admin_money_hold_blocks_parallel_refund(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.clear_booking_held_money_pending(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  UPDATE public.payments
  SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('held_money_pending', false)
  WHERE booking_id = p_booking_id
    AND status = 'captured';
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.clear_booking_held_money_pending(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_booking_held_money_pending(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_lesson_report_admin_money_hold(
  p_booking_id uuid,
  p_admin uuid,
  p_note text,
  p_outcome text,
  p_customer_amount numeric,
  p_provider_amount numeric,
  p_decision_key text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := COALESCE(NULLIF(btrim(p_decision_key), ''), 'lesson_report_sync:' || p_booking_id::text);
BEGIN
  UPDATE public.booking_admin_money_holds h
  SET status = 'resolved',
      outcome = p_outcome,
      customer_amount = COALESCE(p_customer_amount, 0),
      provider_amount = COALESCE(p_provider_amount, 0),
      decided_at = now(),
      decided_by = p_admin,
      decision_note = p_note,
      decision_key = v_key
  WHERE h.booking_id = p_booking_id
    AND h.status = 'open'
    AND h.source = 'lesson_report';

  PERFORM public.clear_booking_held_money_pending(p_booking_id);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_lesson_report_admin_money_hold(uuid, uuid, text, text, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_lesson_report_admin_money_hold(uuid, uuid, text, text, numeric, numeric, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_resolve_online_lesson_issue(
  p_id uuid,
  p_status text,
  p_admin_notes text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking_id uuid;
  v_note text := btrim(p_admin_notes);
  v_admin uuid := auth.uid();
  v_share numeric := 0;
BEGIN
  IF v_admin IS NULL OR public.has_role(v_admin, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid issue status.' USING ERRCODE = '23514';
  END IF;
  IF v_note IS NULL OR v_note = '' THEN
    RAISE EXCEPTION 'Admin notes are required to close an issue.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.online_lesson_issue_reports r
  SET
    status = p_status,
    admin_notes = v_note,
    resolved_at = now(),
    resolved_by = v_admin
  WHERE r.id = p_id
    AND r.status = 'open'
  RETURNING r.booking_id INTO v_booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open online lesson issue not found.' USING ERRCODE = '42501';
  END IF;

  PERFORM public.online_lesson_release_payout_hold(v_booking_id, p_status IN ('rejected', 'resolved'));

  IF p_status IN ('rejected', 'resolved') THEN
    SELECT COALESCE(SUM(e.amount), 0) INTO v_share
    FROM public.provider_ledger_entries e
    WHERE e.booking_id = v_booking_id
      AND e.kind = 'online_provider_share'
      AND e.direction = 'credit';
    PERFORM public.sync_lesson_report_admin_money_hold(
      v_booking_id,
      v_admin,
      v_note,
      'provider',
      0,
      v_share,
      'lesson_report_closed:' || p_id::text
    );
  END IF;

  PERFORM public.clear_booking_held_money_pending(v_booking_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_online_lesson_issue(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_online_lesson_issue(uuid, text, text) TO authenticated;

-- Re-define uphold: same body as 20261210170000, plus admin money-hold sync (#1090).
CREATE OR REPLACE FUNCTION public.admin_uphold_online_lesson_issue(
  p_id uuid,
  p_refund_amount numeric,
  p_admin_notes text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_note text := NULLIF(btrim(COALESCE(p_admin_notes, '')), '');
  v_r public.online_lesson_issue_reports%ROWTYPE;
  v_b public.bookings%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_terms jsonb;
  v_max numeric;
  v_key text := 'lesson_report_upheld:' || p_id::text;
  v_release text;
  v_share numeric := 0;
  v_prior numeric := 0;
  v_debit numeric := 0;
  v_ledger_id uuid;
  v_entry_id uuid;
  v_already numeric;
  v_amount_txt text;
  v_debit_txt text;
  v_service_ar text;
  v_service_en text;
  v_provider_profile uuid;
  v_hold_outcome text;
BEGIN
  IF v_admin IS NULL OR public.has_role(v_admin, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_refund_amount IS NULL OR p_refund_amount <= 0 OR round(p_refund_amount, 2) <> p_refund_amount THEN
    RAISE EXCEPTION 'WALLET_AMOUNT_INVALID: The amount must be positive.' USING ERRCODE = '23514';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'Admin notes are required to close an issue.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_r FROM public.online_lesson_issue_reports WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open online lesson issue not found.' USING ERRCODE = '42501';
  END IF;

  IF v_r.outcome = 'upheld' THEN
    IF v_r.refund_amount IS DISTINCT FROM p_refund_amount THEN
      RAISE EXCEPTION 'WALLET_IDEMPOTENCY_CONFLICT: This report was already upheld with a different amount.'
        USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object(
      'report_id', v_r.id,
      'booking_id', v_r.booking_id,
      'refund_amount', v_r.refund_amount,
      'provider_debit_amount', v_r.provider_debit_amount,
      'replayed', true
    );
  END IF;

  IF v_r.status <> 'open' THEN
    RAISE EXCEPTION 'Open online lesson issue not found.' USING ERRCODE = '42501';
  END IF;
  IF v_r.reporter_role <> 'customer' THEN
    RAISE EXCEPTION 'LESSON_REPORT_NOT_CUSTOMER: Only a customer report can be upheld with a refund.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = v_r.booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_b.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'LESSON_NOT_COMPLETED: The lesson must be completed before the report is upheld.'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.online_lesson_issue_reports r
    WHERE r.booking_id = v_b.id AND r.status = 'open' AND r.id <> p_id
  ) THEN
    RAISE EXCEPTION 'LESSON_REPORT_OTHER_OPEN: Close the other open report on this booking first.'
      USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_ledger_booking:' || v_b.id::text, 0));
  IF public.booking_paymob_money_flag_open(v_b.id) THEN
    RAISE EXCEPTION 'WALLET_REFUND_BLOCKED:paymob_flag_open' USING ERRCODE = '23514';
  END IF;
  PERFORM public.lock_customer_debts(v_b.customer_id);
  PERFORM public.lock_customer_wallet(v_b.customer_id);

  v_terms := public.admin_booking_refund_terms(v_b.id);
  IF v_terms->>'blocked' IS NOT NULL THEN
    RAISE EXCEPTION 'WALLET_REFUND_BLOCKED:%', v_terms->>'blocked' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_pay FROM public.payments WHERE id = (v_terms->>'payment_id')::uuid FOR UPDATE;
  v_terms := public.admin_booking_refund_terms(v_b.id);
  IF v_terms->>'blocked' IS NOT NULL
     OR (v_terms->>'payment_id')::uuid IS DISTINCT FROM v_pay.id
     OR v_terms->>'mode' IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'WALLET_REFUND_BLOCKED:%', COALESCE(v_terms->>'blocked', 'changed') USING ERRCODE = '23514';
  END IF;
  v_max := (v_terms->>'max_refundable')::numeric;
  IF p_refund_amount > v_max THEN
    RAISE EXCEPTION 'WALLET_REFUND_TOO_HIGH: At most % can be refunded.', v_max USING ERRCODE = '23514';
  END IF;

  UPDATE public.online_lesson_issue_reports
  SET status = 'resolved',
      outcome = 'upheld',
      admin_notes = v_note,
      refund_amount = p_refund_amount,
      resolved_at = now(),
      resolved_by = v_admin
  WHERE id = p_id;

  v_release := public.online_lesson_release_payout_hold(v_b.id, true);
  IF v_release NOT IN ('released', 'not_held') THEN
    RAISE EXCEPTION 'WALLET_REFUND_BLOCKED:changed' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(SUM(e.amount), 0) INTO v_share
  FROM public.provider_ledger_entries e
  WHERE e.booking_id = v_b.id
    AND e.kind = 'online_provider_share'
    AND e.direction = 'credit';

  SELECT COALESCE(SUM(e.amount), 0) INTO v_prior
  FROM public.provider_ledger_entries e
  WHERE e.booking_id = v_b.id
    AND e.kind = 'adjustment'
    AND e.direction = 'debit'
    AND e.note LIKE 'lesson_report_upheld:%';

  v_debit := LEAST(p_refund_amount, GREATEST(v_share - v_prior, 0));
  IF v_debit > 0 AND NOT EXISTS (
    SELECT 1 FROM public.provider_ledger_entries e
    WHERE e.booking_id = v_b.id
      AND e.kind = 'adjustment'
      AND e.direction = 'debit'
      AND e.note = v_key
  ) THEN
    v_ledger_id := public.ledger_insert_entry(
      v_b.provider_id, v_b.id, 'adjustment', 'debit', v_debit,
      NULL, v_key, v_admin, NULL
    );
    IF v_ledger_id IS NULL THEN
      RAISE EXCEPTION 'LEDGER_IDEMPOTENCY_CONFLICT: The tutor deduction could not be recorded.'
        USING ERRCODE = '23505';
    END IF;
  ELSE
    v_debit := 0;
  END IF;

  UPDATE public.online_lesson_issue_reports
  SET provider_debit_amount = v_debit
  WHERE id = p_id;

  v_entry_id := public.customer_wallet_insert_entry(
    v_b.customer_id,
    'credit',
    p_refund_amount,
    'admin_lesson_refund',
    v_b.id,
    v_pay.id,
    v_admin,
    v_key,
    jsonb_build_object(
      'admin_reason', v_note,
      'note', v_note,
      'category', 'lesson_refund',
      'mode', 'completed',
      'source', 'lesson_report_upheld',
      'report_id', p_id,
      'provider_debit', v_debit
    )
  );

  PERFORM set_config('app.audit_reason', 'Lesson report upheld: ' || v_note, true);
  PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  v_already := COALESCE((v_pay.metadata->>'wallet_refunded_total')::numeric, 0);
  UPDATE public.payments
  SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'wallet_refunded_total', v_already + p_refund_amount,
        'lesson_report_refunds',
          COALESCE(metadata->'lesson_report_refunds', '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object(
              'report_id', p_id,
              'amount', p_refund_amount,
              'provider_debit', v_debit,
              'wallet_entry_id', v_entry_id,
              'recorded_at', now(),
              'recorded_by', v_admin
            )
          )
      )
  WHERE id = v_pay.id;
  PERFORM set_config('app.ledger_internal_capture', 'off', true);
  PERFORM set_config('app.wallet_checkout_adjust', 'off', true);

  SELECT s.name_ar, s.name_en INTO v_service_ar, v_service_en
  FROM public.services s WHERE s.id = v_b.service_id;
  v_amount_txt := trim(to_char(p_refund_amount, 'FM999999990.##'));
  v_debit_txt := trim(to_char(v_debit, 'FM999999990.##'));

  INSERT INTO public.notifications (
    user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
    payload, deep_link, booking_id
  ) VALUES (
    v_b.customer_id,
    'wallet_lesson_refund',
    'booking',
    'Refund added to your wallet',
    v_amount_txt || ' EGP for your ' || COALESCE(v_service_en, 'lesson') || ' booking was added to your Famy wallet.',
    'Refund added to your wallet',
    'أعدنا مبلغا إلى محفظتك',
    v_amount_txt || ' EGP for your ' || COALESCE(v_service_en, 'lesson') || ' booking was added to your Famy wallet.',
    'راجعنا بلاغك وأعدنا إليك ' || v_amount_txt || ' ج.م في محفظتك من حجز ' || COALESCE(v_service_ar, 'الحصة') || '، ويمكنك استخدامها في أي حجز قادم',
    jsonb_build_object('wallet_entry_id', v_entry_id, 'amount', p_refund_amount, 'booking_id', v_b.id),
    '/wallet',
    v_b.id
  );

  IF v_debit > 0 THEN
    SELECT p.profile_id INTO v_provider_profile FROM public.providers p WHERE p.id = v_b.provider_id;
    IF v_provider_profile IS NOT NULL THEN
      INSERT INTO public.notifications (
        user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
        payload, deep_link, booking_id
      ) VALUES (
        v_provider_profile,
        'lesson_report_upheld',
        'provider',
        'Lesson report upheld',
        'After review, ' || v_debit_txt || ' EGP was deducted from your share of a ' || COALESCE(v_service_en, 'lesson') || ' booking and refunded to the customer.',
        'Lesson report upheld',
        'قبلنا بلاغا عن حصة',
        'After review, ' || v_debit_txt || ' EGP was deducted from your share of a ' || COALESCE(v_service_en, 'lesson') || ' booking and refunded to the customer.',
        'بعد المراجعة خصمنا ' || v_debit_txt || ' ج.م من حقك في حجز ' || COALESCE(v_service_ar, 'الحصة') || ' وأعدناها إلى العميل',
        jsonb_build_object('report_id', p_id, 'amount', v_debit, 'booking_id', v_b.id),
        '/pro/earnings',
        v_b.id
      );
    END IF;
  END IF;

  v_hold_outcome := CASE
    WHEN v_debit > 0 AND v_debit < v_share THEN 'split'
    WHEN p_refund_amount > 0 THEN 'customer'
    ELSE 'provider'
  END;
  PERFORM public.sync_lesson_report_admin_money_hold(
    v_b.id,
    v_admin,
    v_note,
    v_hold_outcome,
    p_refund_amount,
    GREATEST(v_share - v_debit, 0),
    v_key
  );
  PERFORM public.clear_booking_held_money_pending(v_b.id);

  RETURN jsonb_build_object(
    'report_id', p_id,
    'booking_id', v_b.id,
    'refund_amount', p_refund_amount,
    'provider_debit_amount', v_debit,
    'wallet_entry_id', v_entry_id,
    'payout_hold', v_release,
    'replayed', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_uphold_online_lesson_issue(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_uphold_online_lesson_issue(uuid, numeric, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 13) Audit 2 Jan 2026 — backfill review holds, capture-after-cancel queue, admin list
-- ---------------------------------------------------------------------------
DO $backfill$
DECLARE
  v_row record;
BEGIN
  FOR v_row IN
    SELECT r.id AS review_id, r.booking_id
    FROM public.online_session_admin_reviews r
    WHERE r.status = 'open'
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.booking_id = v_row.booking_id
        AND p.status = 'captured'
        AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
        AND public.payment_held_after_card_refund(p) > 0.009
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.booking_admin_money_holds h
      WHERE h.booking_id = v_row.booking_id AND h.status = 'open'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.provider_ledger_entries e
      WHERE e.booking_id = v_row.booking_id
        AND e.kind = 'online_provider_share'
        AND e.direction = 'credit'
    ) THEN
      INSERT INTO public.booking_admin_money_holds (booking_id, source, review_id, status)
      VALUES (v_row.booking_id, 'attendance_review', v_row.review_id, 'open');
      PERFORM public.admin_notify_money_hold_opened(v_row.booking_id);
      PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
      UPDATE public.payments
      SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('held_money_pending', true)
      WHERE booking_id = v_row.booking_id AND status = 'captured';
      PERFORM set_config('app.wallet_checkout_adjust', 'off', true);
    END IF;
  END LOOP;
END;
$backfill$;

CREATE OR REPLACE FUNCTION public.maybe_queue_held_money_after_payment_capture(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.booking_cancelled_after_service_start(p_booking_id) THEN
    RETURN;
  END IF;
  PERFORM public.ensure_booking_admin_money_hold(p_booking_id, 'cancel_after_start', NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.maybe_queue_held_money_after_payment_capture(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maybe_queue_held_money_after_payment_capture(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.provider_review_manual_payment(
  p_payment_id uuid,
  p_action text,
  p_rejection_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pay public.payments%ROWTYPE;
  v_booking_status public.booking_status;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('capture', 'reject') THEN
    RAISE EXCEPTION 'Invalid payment review action.' USING ERRCODE = '23514';
  END IF;

  SELECT p.* INTO v_pay FROM public.payments p WHERE p.id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.bookings b
    JOIN public.providers pr ON pr.id = b.provider_id
    WHERE b.id = v_pay.booking_id AND pr.profile_id = v_uid
  ) AND NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Payment review not authorized.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_pay.payment_method_type, '') = 'online'
     OR COALESCE(v_pay.payment_method_code, '') = 'paymob'
     OR v_pay.method::text = 'paymob' THEN
    RAISE EXCEPTION 'Online payments can only be updated by the payment gateway.' USING ERRCODE = '42501';
  END IF;

  IF v_pay.status NOT IN ('pending', 'pending_review') THEN
    RAISE EXCEPTION 'Payment is not awaiting review.' USING ERRCODE = '23514';
  END IF;

  SELECT b.status INTO v_booking_status FROM public.bookings b WHERE b.id = v_pay.booking_id;

  IF p_action = 'capture' THEN
    IF v_booking_status::text <> 'completed' THEN
      IF NOT (
        v_booking_status::text IN ('cancelled', 'no_show')
        AND public.has_role(v_uid, 'admin')
        AND COALESCE(v_pay.payment_method_type, '') = 'manual_transfer'
        AND v_pay.status = 'pending_review'
        AND NULLIF(btrim(COALESCE(v_pay.proof_path, '')), '') IS NOT NULL
      ) THEN
        RAISE EXCEPTION 'Payment cannot be captured until the booking is completed.' USING ERRCODE = '23514';
      END IF;
    END IF;
    UPDATE public.payments
    SET status = 'captured', captured_at = now(), reviewed_at = now(), reviewed_by = v_uid, rejection_reason = NULL
    WHERE id = p_payment_id;
    PERFORM public.maybe_queue_held_money_after_payment_capture(v_pay.booking_id);
  ELSE
    UPDATE public.payments
    SET status = 'rejected', captured_at = NULL, reviewed_at = now(), reviewed_by = v_uid,
        rejection_reason = NULLIF(btrim(p_rejection_reason), '')
    WHERE id = p_payment_id;
  END IF;

  RETURN jsonb_build_object(
    'payment_id', p_payment_id,
    'status', (SELECT status::text FROM public.payments WHERE id = p_payment_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.provider_review_manual_payment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_review_manual_payment(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_list_open_held_money()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
BEGIN
  IF v_admin IS NULL OR public.has_role(v_admin, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(t) ORDER BY t.created_at ASC)
    FROM (
      SELECT
        h.id,
        h.booking_id,
        h.source,
        h.status,
        h.created_at,
        h.report_id,
        h.review_id,
        public.booking_admin_decidable_amount(h.booking_id) AS amount_held,
        COALESCE(b.carried_fees_amount, 0) AS carried_fees_amount,
        cp.full_name AS customer_name,
        pp.full_name AS provider_name,
        b.start_at AS lesson_start,
        GREATEST(0, EXTRACT(EPOCH FROM (now() - h.created_at)) / 60)::int AS waiting_minutes,
        CASE
          WHEN h.source = 'cancel_after_start' THEN (
            SELECT bc.reason_code
            FROM public.booking_cancellations bc
            WHERE bc.booking_id = h.booking_id
            ORDER BY bc.cancelled_at DESC
            LIMIT 1
          )
          WHEN h.source = 'lesson_report' THEN (
            SELECT r.category::text
            FROM public.online_lesson_issue_reports r
            WHERE r.id = h.report_id
          )
          WHEN h.source = 'attendance_review' THEN (
            SELECT NULLIF(btrim(split_part(r.reason, ':', 2)), '')
            FROM public.online_session_admin_reviews r
            WHERE r.id = h.review_id
          )
          ELSE NULL
        END AS reason_code,
        CASE
          WHEN h.source = 'cancel_after_start' THEN (
            SELECT bc.reason_name_ar
            FROM public.booking_cancellations bc
            WHERE bc.booking_id = h.booking_id
            ORDER BY bc.cancelled_at DESC
            LIMIT 1
          )
          ELSE NULL
        END AS cancel_reason_label_ar,
        public.online_session_overlap_minutes(h.booking_id) AS overlap_minutes,
        public.online_session_participant_present(h.booking_id, 'customer') AS customer_joined,
        public.online_session_participant_present(h.booking_id, 'provider') AS provider_joined
      FROM public.booking_admin_money_holds h
      JOIN public.bookings b ON b.id = h.booking_id
      JOIN public.profiles cp ON cp.id = b.customer_id
      JOIN public.providers pr ON pr.id = b.provider_id
      JOIN public.profiles pp ON pp.id = pr.profile_id
      WHERE h.status = 'open'
      ORDER BY h.created_at ASC
    ) t
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_open_held_money() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_open_held_money() TO authenticated, service_role;