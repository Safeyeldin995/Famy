-- PR #924 (journey h1): confirm the money arrived, then refund. Never refund unconfirmed money.
--
-- Full CREATE OR REPLACE of the latest definitions (provider_review_manual_payment from
-- 20261125140300_audit_security_money_batch.sql; admin_payment_situation from
-- 20261126130100_audit_money_batch_a.sql as patched by 20261201131500_f5_admin_payment_counts.sql;
-- admin_payment_queue / admin_payment_queue_counts from 20261201131500), grants kept:
--  a. provider_review_manual_payment: an admin may capture a manual transfer with a receipt
--     when the booking is cancelled or no_show. Everything else is unchanged, including the
--     completed-only rule for active bookings and for providers.
--     tg_validate_payment_capture (latest: 20261125140100_audit_money_batch_high.sql) allows the
--     same case; ledger_apply_booking_shares skips non-completed bookings, so no provider credit.
--  b. admin_payment_situation: that payment is 'transferToConfirm' (was 'refundDue'), the same
--     as the app (src/components/admin/paymentSituation.ts). It is listed and counted in
--     «تحتاج قرارا» (needs_action); «مبالغ مستحقة الإعادة» holds confirmed money only.
--  c. One condition for "a transfer an admin may confirm on a closed booking" in all three
--     places (provider_review_manual_payment, tg_validate_payment_capture, admin_payment_situation):
--     payment_method_type = 'manual_transfer' exactly (prod: the instapay method is typed
--     manual_transfer and no payment row is typed otherwise).
--  d. notify_payment_status_change (latest live body: 20261125133000 as patched in place by
--     20261205160000_msa_arabic_copy.sql): a capture on a cancelled / no-show booking no longer
--     says "paid / ready". The customer gets one honest message, the provider gets nothing.
--  e. admin_record_payment_refund (latest: 20261123230200_codex_p1_round2.sql): refunds captured
--     money only. An unconfirmed receipt is confirmed first (provider_review_manual_payment).

CREATE OR REPLACE FUNCTION public.provider_review_manual_payment(p_payment_id uuid, p_action text, p_rejection_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_pay public.payments%ROWTYPE;
  v_booking_status public.booking_status;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('capture', 'reject') THEN
    RAISE EXCEPTION 'Invalid payment review action.' USING ERRCODE = '23514';
  END IF;

  SELECT p.* INTO v_pay
  FROM public.payments p
  WHERE p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.bookings b
    JOIN public.providers pr ON pr.id = b.provider_id
    WHERE b.id = v_pay.booking_id
      AND pr.profile_id = v_uid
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

  SELECT b.status INTO v_booking_status
  FROM public.bookings b
  WHERE b.id = v_pay.booking_id;

  IF p_action = 'capture' THEN
    IF v_booking_status::text <> 'completed' THEN
      -- PR #924: on a cancelled / no-show booking an ADMIN may confirm an InstaPay receipt
      -- (Famy checks the money arrived), then refund it to the wallet. Nobody else, and no
      -- active booking: those keep the completed-only rule (#788).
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
    SET
      status = 'captured',
      captured_at = now(),
      reviewed_at = now(),
      reviewed_by = v_uid,
      rejection_reason = NULL
    WHERE id = p_payment_id;
  ELSE
    UPDATE public.payments
    SET
      status = 'rejected',
      captured_at = NULL,
      reviewed_at = now(),
      reviewed_by = v_uid,
      rejection_reason = NULLIF(btrim(p_rejection_reason), '')
    WHERE id = p_payment_id;
  END IF;

  RETURN jsonb_build_object(
    'payment_id', p_payment_id,
    'status', (SELECT status::text FROM public.payments WHERE id = p_payment_id)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_review_manual_payment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_review_manual_payment(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_payment_situation(p_status text, p_payment_method_type text, p_method text, p_proof_path text, p_booking_status text, p_has_cash_ledger boolean, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status text := COALESCE(p_status, '');
  v_booking text := COALESCE(p_booking_status, '');
  v_type text;
  v_closed boolean;
  v_proof text := NULLIF(btrim(COALESCE(p_proof_path, '')), '');
  v_meta jsonb := COALESCE(p_metadata, '{}'::jsonb);
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;

  v_type := COALESCE(
    NULLIF(p_payment_method_type, ''),
    CASE COALESCE(p_method, '')
      WHEN 'instapay' THEN 'manual_transfer'
      WHEN 'cash' THEN 'cash'
      WHEN 'paymob' THEN 'online'
      WHEN 'card' THEN 'online'
      ELSE ''
    END
  );
  v_closed := v_booking IN ('cancelled', 'no_show');

  IF NULLIF(v_meta->>'paymob_resolved_at', '') IS NULL
     AND (
       COALESCE((v_meta->>'capture_shortfall')::numeric, 0) > 0
       OR COALESCE((v_meta->>'needs_admin_review')::boolean, false)
       OR NULLIF(v_meta->>'gateway_refund_recorded_at', '') IS NOT NULL
       OR COALESCE((v_meta->>'unmapped_order')::boolean, false)
       OR COALESCE((v_meta->>'paymob_unmapped')::boolean, false)
     )
  THEN
    RETURN 'paymobNeedsAction';
  END IF;

  -- #518: refunded to the customer's wallet already (customer cancel, online
  -- no-show). Recording another refund would pay the customer twice.
  IF v_status IN ('captured', 'partially_refunded')
     AND (
       COALESCE(v_meta->>'refund_settled_via_wallet', '') = 'true'
       OR COALESCE(v_meta->>'wallet_refund_settled', '') = 'true'
     )
  THEN
    IF v_status = 'partially_refunded'
       OR COALESCE(NULLIF(v_meta->>'cancellation_fee', '')::numeric, 0) > 0 THEN
      RETURN 'partiallyRefunded';
    END IF;
    RETURN 'refunded';
  END IF;

  -- PR #924: never refund money Famy has not confirmed. An unconfirmed receipt on a
  -- closed booking is confirmed first (then refunded) or rejected.
  IF v_closed AND v_status = 'pending_review'
     AND COALESCE(p_payment_method_type, '') = 'manual_transfer' AND v_proof IS NOT NULL THEN
    RETURN 'transferToConfirm';
  END IF;
  IF v_closed AND v_status = 'captured' AND v_type IN ('online', 'manual_transfer') THEN
    RETURN 'refundDue';
  END IF;
  IF v_status = 'captured' THEN RETURN 'paid'; END IF;
  IF v_status = 'refunded' THEN RETURN 'refunded'; END IF;
  IF v_status = 'partially_refunded' THEN RETURN 'partiallyRefunded'; END IF;
  IF v_status = 'rejected' THEN RETURN 'rejected'; END IF;
  IF v_status = 'failed' THEN RETURN 'failed'; END IF;
  IF v_status = 'pending_review'
     AND v_type = 'manual_transfer'
     AND v_proof IS NOT NULL
     AND NOT v_closed THEN
    RETURN CASE WHEN v_booking = 'completed' THEN 'review' ELSE 'reviewAfterLesson' END;
  END IF;

  IF v_status IN ('pending', 'pending_review', 'authorized') THEN
    IF v_closed THEN RETURN 'noPaymentDue'; END IF;
    IF v_type = 'cash' THEN
      IF v_booking <> 'completed' THEN RETURN 'cashAtVisit'; END IF;
      IF COALESCE(p_has_cash_ledger, false) THEN RETURN 'cashRecorded'; END IF;
      RETURN 'cashUnconfirmed';
    END IF;
    IF v_type = 'manual_transfer' THEN
      IF v_proof IS NOT NULL THEN RETURN CASE WHEN v_booking = 'completed' THEN 'review' ELSE 'reviewAfterLesson' END; END IF;
      RETURN 'awaitingProof';
    END IF;
    IF v_type = 'online' THEN RETURN 'awaitingCard'; END IF;
  END IF;

  RETURN 'other';
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_payment_situation(text, text, text, text, text, boolean, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_situation(text, text, text, text, text, boolean, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_payment_queue(p_tab text, p_query text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tab text := lower(btrim(COALESCE(p_tab, '')));
  v_query text := btrim(COALESCE(p_query, ''));
  v_code text;
  v_limit int := GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
  v_offset int := GREATEST(COALESCE(p_offset, 0), 0);
  v_total bigint;
  v_items jsonb;
  v_unmapped bigint;
  v_unmapped_items jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF v_tab NOT IN (
    'refunds_due', 'receipts_ready', 'receipts_waiting', 'cash_to_confirm', 'needs_action', 'paymob'
  ) THEN
    RAISE EXCEPTION 'Invalid payment queue tab' USING ERRCODE = '23514';
  END IF;

  v_code := regexp_replace(upper(replace(v_query, '-', '')), '^#', '');

  WITH payment_rows AS (
    SELECT
      p.*,
      b.status::text AS booking_status,
      cp.full_name AS customer_name,
      b.provider_id,
      pp.id AS provider_profile_id,
      pp.full_name AS provider_name,
      EXISTS (
        SELECT 1
        FROM public.provider_ledger_entries e
        WHERE e.booking_id = p.booking_id
          AND e.kind = 'cash_collected_platform_share'
      ) AS has_cash_ledger
    FROM public.payments p
    JOIN public.bookings b ON b.id = p.booking_id
    JOIN public.profiles cp ON cp.id = b.customer_id
    JOIN public.providers pro ON pro.id = b.provider_id
    JOIN public.profiles pp ON pp.id = pro.profile_id
  ),
  situated AS (
    SELECT r.*,
      public.admin_payment_situation(
        r.status::text,
        r.payment_method_type,
        r.method::text,
        r.proof_path,
        r.booking_status,
        r.has_cash_ledger,
        r.metadata
      ) AS situation
    FROM payment_rows r
  ),
  query_filtered AS (
    SELECT s.*
    FROM situated s
    WHERE v_query = ''
       OR COALESCE(s.customer_name, '') ILIKE '%' || v_query || '%'
       OR COALESCE(s.provider_name, '') ILIKE '%' || v_query || '%'
       OR s.booking_id::text ILIKE '%' || v_query || '%'
       OR (
         v_code <> ''
         AND upper(replace(s.booking_id::text, '-', '')) ILIKE v_code || '%'
       )
  ),
  filtered AS (
    SELECT s.*
    FROM query_filtered s
    WHERE (v_tab = 'refunds_due' AND s.situation = 'refundDue')
       OR (v_tab = 'receipts_ready' AND s.situation = 'review')
       OR (v_tab = 'receipts_waiting' AND s.situation = 'reviewAfterLesson')
       OR (v_tab = 'cash_to_confirm' AND s.situation = 'cashUnconfirmed')
       OR (
         v_tab = 'needs_action'
         AND s.situation IN ('refundDue', 'transferToConfirm', 'review', 'cashUnconfirmed', 'paymobNeedsAction')
       )
       OR (v_tab = 'paymob' AND s.situation = 'paymobNeedsAction')
  ),
  page AS (
    SELECT f.*
    FROM filtered f
    ORDER BY f.created_at DESC, f.id DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    (SELECT count(*) FROM filtered),
    COALESCE((
      SELECT jsonb_agg(
        (to_jsonb(pg) - ARRAY[
          'booking_status', 'customer_name', 'provider_id',
          'provider_profile_id', 'provider_name'
        ]) || jsonb_build_object(
          'booking', jsonb_build_object(
            'id', pg.booking_id,
            'status', pg.booking_status,
            'customer', jsonb_build_object(
              'id', pg.customer_id,
              'full_name', pg.customer_name
            ),
            'provider', jsonb_build_object(
              'id', pg.provider_id,
              'profile', jsonb_build_object(
                'id', pg.provider_profile_id,
                'full_name', pg.provider_name
              )
            )
          )
        )
        ORDER BY pg.created_at DESC, pg.id DESC
      )
      FROM page pg
    ), '[]'::jsonb)
  INTO v_total, v_items;

  -- Unmapped Paymob captures have no payment row: they belong to both lists.
  IF v_tab IN ('needs_action', 'paymob') THEN
    SELECT count(*) INTO v_unmapped
    FROM public.paymob_unmapped_captures u
    WHERE u.needs_admin_review AND u.reconciled_payment_id IS NULL;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', NULL,
          'booking_id', NULL,
          'customer_id', NULL,
          'amount', round(u.amount_cents::numeric / 100.0, 2),
          'currency', COALESCE(u.currency, 'EGP'),
          'status', 'captured',
          'method', 'paymob',
          'payment_method_type', 'online',
          'payment_method_code', 'paymob',
          'created_at', u.created_at,
          'metadata', u.metadata || jsonb_build_object(
            'paymob_unmapped', true,
            'paymob_order_id', u.paymob_order_id,
            'paymob_transaction_id', u.paymob_transaction_id,
            'needs_admin_review', true
          ),
          'situation', 'paymobNeedsAction',
          'booking', NULL
        ) ORDER BY u.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_unmapped_items
    FROM public.paymob_unmapped_captures u
    WHERE u.needs_admin_review AND u.reconciled_payment_id IS NULL;

    v_total := COALESCE(v_total, 0) + COALESCE(v_unmapped, 0);
    v_items := COALESCE(v_items, '[]'::jsonb) || COALESCE(v_unmapped_items, '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'tab', v_tab,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_payment_queue(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_queue(text, text, integer, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_payment_queue_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_refunds bigint;
  v_receipts bigint;
  v_receipts_waiting bigint;
  v_cash bigint;
  v_needs_action bigint;
  v_fee_payments bigint;
  v_unmapped bigint;
  v_paymob bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;

  WITH situated AS (
    SELECT
      public.admin_payment_situation(
        p.status::text,
        p.payment_method_type,
        p.method::text,
        p.proof_path,
        b.status::text,
        EXISTS (
          SELECT 1
          FROM public.provider_ledger_entries e
          WHERE e.booking_id = p.booking_id
            AND e.kind = 'cash_collected_platform_share'
        ),
        p.metadata
      ) AS situation
    FROM public.payments p
    JOIN public.bookings b ON b.id = p.booking_id
  )
  SELECT
    count(*) FILTER (WHERE situation = 'refundDue'),
    count(*) FILTER (WHERE situation = 'review'),
    count(*) FILTER (WHERE situation = 'reviewAfterLesson'),
    count(*) FILTER (WHERE situation = 'cashUnconfirmed'),
    count(*) FILTER (WHERE situation IN ('refundDue', 'transferToConfirm', 'review', 'cashUnconfirmed', 'paymobNeedsAction')),
    count(*) FILTER (WHERE situation = 'paymobNeedsAction')
  INTO v_refunds, v_receipts, v_receipts_waiting, v_cash, v_needs_action, v_paymob
  FROM situated;

  SELECT count(*)
  INTO v_fee_payments
  FROM public.customer_debt_settlements s
  WHERE s.status = 'pending_review';

  SELECT count(*)
  INTO v_unmapped
  FROM public.paymob_unmapped_captures u
  WHERE u.needs_admin_review AND u.reconciled_payment_id IS NULL;

  -- needs_action is exactly the «تحتاج إجراء» list (it includes unmapped Paymob
  -- captures); decisions_total adds the fee payments that live in their own tab.
  v_needs_action := COALESCE(v_needs_action, 0) + COALESCE(v_unmapped, 0);

  RETURN jsonb_build_object(
    'refunds_due', COALESCE(v_refunds, 0),
    'receipts_ready', COALESCE(v_receipts, 0),
    'receipts_waiting', COALESCE(v_receipts_waiting, 0),
    'cash_to_confirm', COALESCE(v_cash, 0),
    'needs_action', v_needs_action,
    'fee_payments', COALESCE(v_fee_payments, 0),
    'decisions_total', v_needs_action + COALESCE(v_fee_payments, 0),
    'paymob', COALESCE(v_paymob, 0) + COALESCE(v_unmapped, 0)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_payment_queue_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_queue_counts() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tg_validate_payment_capture()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_booking_status public.booking_status;
  v_service_mode text;
BEGIN
  IF NEW.status = 'captured'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'captured') THEN
    IF current_setting('app.ledger_internal_capture', true) = 'on' THEN
      RETURN NEW;
    END IF;

    IF COALESCE(NEW.payment_method_code, '') = 'paymob'
       AND COALESCE(NEW.payment_method_type, '') = 'online' THEN
      IF EXISTS (
        SELECT 1
        FROM public.paymob_webhook_events e
        WHERE e.payment_id = NEW.id
          AND e.outcome = 'captured'
      ) THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION
        'Paymob online payments can only be captured by the verified webhook.'
        USING ERRCODE = '42501';
    END IF;

    SELECT b.status, b.service_mode
      INTO v_booking_status, v_service_mode
    FROM public.bookings b
    WHERE b.id = NEW.booking_id;

    IF v_service_mode = 'online'
       AND v_booking_status IN ('pending', 'confirmed') THEN
      IF auth.uid() IS NULL
         OR public.has_role(auth.uid(), 'admin')
         OR current_setting('app.ledger_internal_capture', true) = 'on' THEN
        RETURN NEW;
      END IF;
    END IF;

    -- PR #924: an admin confirms an InstaPay receipt on a cancelled / no-show booking
    -- (then refunds it to the wallet). The provider ledger ignores non-completed bookings
    -- (ledger_apply_booking_shares), so the provider is never credited for it.
    IF TG_OP = 'UPDATE'
       AND v_booking_status IN ('cancelled', 'no_show')
       AND OLD.status = 'pending_review'
       AND COALESCE(NEW.payment_method_type, '') = 'manual_transfer'
       AND NULLIF(btrim(COALESCE(NEW.proof_path, '')), '') IS NOT NULL
       AND auth.uid() IS NOT NULL
       AND public.has_role(auth.uid(), 'admin') THEN
      RETURN NEW;
    END IF;

    IF v_booking_status IS DISTINCT FROM 'completed' THEN
      RAISE EXCEPTION
        'Payment cannot be captured until the booking is completed (current booking status: %)',
        v_booking_status
        USING ERRCODE = '42501';
    END IF;

    IF COALESCE(NEW.payment_method_type, '') = 'cash' THEN
      RETURN NEW;
    END IF;

    IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION
      'This payment method can only be captured after admin review.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.tg_validate_payment_capture() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tg_validate_payment_capture() TO service_role;

CREATE OR REPLACE FUNCTION public.notify_payment_status_change(p_payment public.payments)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_provider_user uuid;
  v_customer_deep_link text;
  v_provider_deep_link text;
  v_amount_text text;
BEGIN
  IF p_payment.booking_id IS NULL THEN
    RETURN;
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_payment.booking_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_booking.provider_id;
  v_customer_deep_link := '/booking/' || v_booking.id;
  v_provider_deep_link := '/pro/booking/' || v_booking.id;
  v_amount_text := trim(to_char(p_payment.amount, 'FM999999990.00'));

  -- PR #924: money confirmed on a cancelled / no-show booking is refunded, not "paid and
  -- ready". Tell the customer that honestly, once; tell the provider nothing.
  IF p_payment.status = 'captured' AND v_booking.status::text IN ('cancelled', 'no_show') THEN
    IF EXISTS (
      SELECT 1
      FROM public.notifications n
      WHERE n.type = 'transfer_received_refund_due'
        AND n.payload->>'payment_id' = p_payment.id::text
        AND n.user_id = v_booking.customer_id
    ) THEN
      RETURN;
    END IF;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_booking.customer_id,
      'transfer_received_refund_due',
      'booking',
      'Transfer received',
      'We received your transfer and will return the amount to your wallet.',
      'Transfer received',
      'استلمنا تحويلك',
      'We received your transfer and will return the amount to your wallet.',
      'استلمنا تحويلك، وسنعيد المبلغ إلى محفظتك',
      jsonb_build_object(
        'payment_id', p_payment.id,
        'booking_id', v_booking.id,
        'amount', p_payment.amount
      ),
      v_customer_deep_link,
      v_booking.id
    );
    RETURN;
  END IF;

  IF p_payment.status = 'captured' THEN
    IF EXISTS (
      SELECT 1
      FROM public.notifications n
      WHERE n.type = 'payment_received'
        AND n.payload->>'payment_id' = p_payment.id::text
        AND n.user_id = v_booking.customer_id
    ) THEN
      RETURN;
    END IF;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_booking.customer_id,
      'payment_received',
      'booking',
      'Payment received',
      'Your payment for this booking is confirmed.',
      'Payment received',
      'تم الدفع',
      'Your payment for this booking is confirmed.',
      'تم تأكيد دفع حجزك',
      jsonb_build_object(
        'payment_id', p_payment.id,
        'booking_id', v_booking.id,
        'amount', p_payment.amount
      ),
      v_customer_deep_link,
      v_booking.id
    );

    IF v_provider_user IS NOT NULL THEN
      INSERT INTO public.notifications (
        user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
        payload, deep_link, booking_id
      ) VALUES (
        v_provider_user,
        'payment_received',
        'booking',
        'Booking paid',
        'Payment is in — this booking is ready to go.',
        'Booking paid',
        'تم دفع الحجز وهو جاهز',
        'Payment is in — this booking is ready to go.',
        'تم دفع الحصة أو الحجز وهو جاهز',
        jsonb_build_object(
          'payment_id', p_payment.id,
          'booking_id', v_booking.id,
          'amount', p_payment.amount
        ),
        v_provider_deep_link,
        v_booking.id
      );
    END IF;
    RETURN;
  END IF;

  IF p_payment.status = 'rejected'
     AND COALESCE(p_payment.payment_method_type, '') = 'manual_transfer' THEN
    IF EXISTS (
      SELECT 1
      FROM public.notifications n
      WHERE n.type = 'instapay_receipt_rejected'
        AND n.payload->>'payment_id' = p_payment.id::text
    ) THEN
      RETURN;
    END IF;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_booking.customer_id,
      'instapay_receipt_rejected',
      'booking',
      'Transfer not confirmed',
      COALESCE(NULLIF(btrim(p_payment.rejection_reason), ''), 'Your InstaPay receipt was not accepted.'),
      'Transfer not confirmed',
      'لم يتم تأكيد التحويل',
      COALESCE(NULLIF(btrim(p_payment.rejection_reason), ''), 'Your InstaPay receipt was not accepted.'),
      COALESCE(
        NULLIF(btrim(p_payment.rejection_reason), ''),
        'لم يقبل إيصال إنستاباي'
      ),
      jsonb_build_object(
        'payment_id', p_payment.id,
        'booking_id', v_booking.id,
        'rejection_reason', p_payment.rejection_reason,
        'amount', p_payment.amount
      ),
      v_customer_deep_link,
      v_booking.id
    );
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_payment_status_change(public.payments) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_payment_status_change(public.payments) TO service_role;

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
  SELECT * INTO v_booking FROM public.bookings b WHERE b.id = v_pay.booking_id;

  IF COALESCE((v_pay.metadata->>'refund_settled_via_wallet')::boolean, false)
     OR COALESCE(v_pay.metadata->>'wallet_refund_settled', 'false') = 'true' THEN
    RAISE EXCEPTION 'Refund already settled via customer wallet.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.customer_wallet_entries e
    WHERE e.payment_id = p_payment_id
      AND e.reason IN ('provider_cancelled', 'customer_cancelled_refund')
  ) THEN
    RAISE EXCEPTION 'Refund already settled via customer wallet.' USING ERRCODE = '23514';
  END IF;

  IF v_booking.status::text NOT IN ('cancelled', 'no_show') THEN
    RAISE EXCEPTION 'Refunds are recorded only for cancelled or no-show bookings' USING ERRCODE = '23514';
  END IF;
  -- PR #924: captured (confirmed) money only. A receipt still under review is confirmed
  -- first with provider_review_manual_payment, then refunded.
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
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_payment_refund(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_payment_refund(uuid, text) TO authenticated, service_role;
