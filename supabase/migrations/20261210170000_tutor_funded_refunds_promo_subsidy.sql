-- Tutor-funded refunds for upheld lesson reports, and Famy-funded promo
-- discounts on cash bookings (Product Owner decisions, 2026-12-10).
--
-- 1. admin_uphold_online_lesson_issue(p_id, p_refund_amount, p_admin_notes)
--    An admin upholds a customer's online-lesson report against the tutor
--    (the tutor did not attend, or the lesson failed on their side). In one
--    transaction it:
--      a) closes the report as 'resolved' with outcome 'upheld' and stores the
--         refund and the tutor deduction on the report;
--      b) credits the customer wallet with p_refund_amount (reason
--         admin_lesson_refund, key 'lesson_report_upheld:<report>'), capped by
--         admin_booking_refund_terms().max_refundable, i.e. what the customer
--         paid for the booking minus every earlier refund (card or wallet);
--      c) debits the tutor ledger by the same amount ('adjustment' debit, note
--         'lesson_report_upheld:<report>'), never more than the tutor share of
--         the booking (minus earlier upheld deductions). If the admin refunds
--         more than the tutor share, Famy funds the rest from its commission;
--      d) releases the payout hold through online_lesson_release_payout_hold()
--         when no other report on the booking is open. On a completed lesson
--         the hold debit and its release credit cancel out, so the tutor ends
--         at share - deduction.
--    Re-calling with the same amount returns the stored result; a different
--    amount is refused. Admin only (has_role('admin') also requires MFA/aal2).
--    Only customer reports on completed lessons can be upheld this way.
--
-- 2. ledger_apply_booking_shares: on a cash booking where the promo discount
--    took the collected total below the provider's net share, credit the
--    provider the gap ('adjustment' credit, note 'promo_subsidy:<booking>',
--    payment_method 'cash'), once per booking. Famy funds the discount:
--      cash collected - commission debit + subsidy credit = price_provider_net.
--    Card/online/transfer bookings already credit the full price_provider_net
--    (computed before the discount), so they are unchanged.
--    No backfill: Production had no completed cash booking with total < net.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, the CHECK is added only when missing,
-- functions are CREATE OR REPLACE with unchanged signatures and grants are
-- re-applied.

-- ---------------------------------------------------------------------------
-- 1a. Report outcome columns (admin-only: no column grant to authenticated)
-- ---------------------------------------------------------------------------
ALTER TABLE public.online_lesson_issue_reports
  ADD COLUMN IF NOT EXISTS outcome text,
  ADD COLUMN IF NOT EXISTS refund_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS provider_debit_amount numeric(10,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.online_lesson_issue_reports'::regclass
      AND conname = 'online_lesson_issue_reports_outcome_check'
  ) THEN
    ALTER TABLE public.online_lesson_issue_reports
      ADD CONSTRAINT online_lesson_issue_reports_outcome_check
      CHECK (outcome IS NULL OR (outcome = 'upheld' AND status = 'resolved'));
  END IF;
END;
$$;

COMMENT ON COLUMN public.online_lesson_issue_reports.outcome IS
  'upheld: the report was upheld against the tutor and the customer refunded from the tutor share (admin_uphold_online_lesson_issue).';
COMMENT ON COLUMN public.online_lesson_issue_reports.refund_amount IS
  'Amount credited to the customer wallet when the report was upheld.';
COMMENT ON COLUMN public.online_lesson_issue_reports.provider_debit_amount IS
  'Amount deducted from the tutor ledger when the report was upheld (at most the tutor share).';

-- ---------------------------------------------------------------------------
-- 1b. admin_uphold_online_lesson_issue
-- ---------------------------------------------------------------------------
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
  v_cutoff timestamptz;
  v_entry_id uuid;
  v_already numeric;
  v_amount_txt text;
  v_debit_txt text;
  v_service_ar text;
  v_service_en text;
  v_provider_profile uuid;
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

  -- Already upheld: same amount replays, a different amount is refused.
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

  -- Lock order: booking row, booking ledger, customer debts, wallet, payment
  -- (completion path: booking -> ledger; wallet refunds: debts -> wallet -> payment).
  SELECT * INTO v_b FROM public.bookings WHERE id = v_r.booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_b.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'LESSON_NOT_COMPLETED: The lesson must be completed before the report is upheld.'
      USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_ledger_booking:' || v_b.id::text, 0));
  PERFORM public.lock_customer_debts(v_b.customer_id);
  PERFORM public.lock_customer_wallet(v_b.customer_id);

  v_terms := public.admin_booking_refund_terms(v_b.id);
  IF v_terms->>'blocked' IS NOT NULL THEN
    RAISE EXCEPTION 'WALLET_REFUND_BLOCKED:%', v_terms->>'blocked' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_pay FROM public.payments WHERE id = (v_terms->>'payment_id')::uuid FOR UPDATE;
  -- Re-read the terms now that the payment row is locked.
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

  -- a) Close the report as upheld.
  UPDATE public.online_lesson_issue_reports
  SET status = 'resolved',
      outcome = 'upheld',
      admin_notes = v_note,
      refund_amount = p_refund_amount,
      resolved_at = now(),
      resolved_by = v_admin
  WHERE id = p_id;

  -- d) Release the payout hold when this was the last open report. The tutor
  --    is charged explicitly below, so the release does not depend on refunds.
  v_release := public.online_lesson_release_payout_hold(v_b.id, true);

  -- c) Tutor share of this booking: the share credited to the ledger, or, while
  --    another report keeps the hold, the share that will be credited when it
  --    closes (same rule as ledger_apply_booking_shares).
  SELECT COALESCE(SUM(e.amount), 0) INTO v_share
  FROM public.provider_ledger_entries e
  WHERE e.booking_id = v_b.id
    AND e.kind = 'online_provider_share'
    AND e.direction = 'credit';
  IF v_share = 0 AND v_release = 'open_reports' THEN
    SELECT s.ledger_auto_from INTO v_cutoff FROM public.provider_settlement_settings() s;
    IF v_pay.status = 'captured'
       AND COALESCE(v_pay.payment_method_type, '') IN ('online', 'manual_transfer')
       AND v_b.completed_at IS NOT NULL
       AND (v_cutoff IS NULL OR v_b.completed_at >= v_cutoff) THEN
      v_share := GREATEST(COALESCE(v_b.price_provider_net, 0), 0);
    END IF;
  END IF;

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
    PERFORM public.ledger_insert_entry(
      v_b.provider_id, v_b.id, 'adjustment', 'debit', v_debit,
      NULL, v_key, v_admin, NULL
    );
  ELSE
    v_debit := 0;
  END IF;

  UPDATE public.online_lesson_issue_reports
  SET provider_debit_amount = v_debit
  WHERE id = p_id;

  -- b) Customer wallet credit.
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

  -- The payment stays captured; track the refunded total like the goodwill
  -- refund so later refunds are capped correctly.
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

ALTER FUNCTION public.admin_uphold_online_lesson_issue(uuid, numeric, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_uphold_online_lesson_issue(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_uphold_online_lesson_issue(uuid, numeric, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.admin_uphold_online_lesson_issue(uuid, numeric, text) IS
  'Admin: uphold a customer online-lesson report; refund the customer wallet and deduct the same amount from the tutor share (capped at the share), then release the payout hold.';

-- ---------------------------------------------------------------------------
-- 2. ledger_apply_booking_shares: promo subsidy on cash bookings
-- ---------------------------------------------------------------------------
-- Live Production definition (md5 67440cb7952935667955787b3c7423b9) with one
-- added block in the cash branch. Same signature, SECURITY DEFINER,
-- search_path, owner and grants.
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
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_ledger_booking:' || p_booking_id::text, 0));
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR v_booking.status IS DISTINCT FROM 'completed' THEN
    RETURN;
  END IF;

  IF v_booking.provider_payout_held
     OR EXISTS (
       SELECT 1 FROM public.online_lesson_issue_reports r
       WHERE r.booking_id = p_booking_id AND r.status = 'open'
     )
     -- #519 / #526: hold until an admin resolves the Paymob money flag.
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
    -- Famy funds promo discounts: when the discount took the cash the provider
    -- collects below their net share, Famy owes them the gap (once per booking;
    -- the booking ledger lock above serialises callers).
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
        v_promo_subsidy, 'cash', v_promo_key, NULL, NULL
      );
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

REVOKE ALL ON FUNCTION public.ledger_apply_booking_shares(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_apply_booking_shares(uuid) TO service_role;
