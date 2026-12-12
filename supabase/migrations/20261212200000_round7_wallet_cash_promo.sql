-- ============================================================
-- Round 7: wallet on cash bookings, promo release, unpaid expiry race.
--
-- Every function below is re-derived from its latest definition in
-- supabase/migrations (named above each block) and keeps its signature,
-- SECURITY DEFINER, search_path and grants (re-applied). CREATE OR REPLACE
-- keeps owner and ACL. No DROP of data, no CASCADE. Safe to re-run.
--
-- 1) Wallet balance used at checkout on a CASH booking
--    customer_apply_wallet_at_checkout debits the customer's wallet and lowers
--    payments.amount to the cash remainder (or captures the cash row when the
--    wallet covers everything). The provider collects only that remainder, so
--    Famy holds the wallet part and owes it to the provider.
--    * ledger_apply_booking_shares (cash branch): credits the provider the
--      wallet amount once per booking ('adjustment' credit, note and
--      idempotency key 'wallet_checkout:<booking>'), unless that wallet amount
--      was already given back to the customer. With 100 total, 85 net and 30
--      wallet: 70 cash - 15 commission + 30 wallet = 85.
--    * restore_customer_wallet_checkout_debit: gives back the wallet part of a
--      cash row (pending, or captured by the wallet alone) only when the
--      booking is cancelled, never during a no-show or after a rejected card
--      attempt on a live booking. It locks the booking row and takes the
--      ledger's per-booking lock, and never runs for a completed booking or
--      after the provider was credited, so no booking both credits the
--      provider and refunds the customer. This also covers its callers
--      customer_release_booking_checkout_wallet (no-show branch) and
--      paymob_apply_transaction_webhook (rejected card), which are unchanged.
--    * admin_resolve_no_show and admin_resolve_dispute: when the booking ends
--      'cancelled' and Famy holds no money, the wallet part goes back to the
--      customer, as in cancel_booking() and admin_set_booking_status(). A
--      no-show fee stays a customer debt (tg_record_customer_fee_debt), as now.
--      admin_resolve_no_show now also needs an outcome (completed or
--      cancelled) to resolve or reject a report while the booking is still in
--      no_show, the same rule as admin_resolve_dispute.
--    No backfill: completed cash bookings from before this migration are not
--    re-credited automatically.
--
-- 2) Promo codes of bookings that never happened
--    trg_booking_promo_release: when a booking moves from pending, confirmed,
--    on_the_way or arrived to 'cancelled' (customer or provider cancel,
--    provider decline, expiry of pending or unpaid bookings) and no money was
--    ever held or captured for it, its redemption row is deleted and the
--    code's usage_count goes down by one (never below 0). Deleting the row
--    makes it idempotent.
--    first_booking_only (validate_promo_code, get_checkout_promo_codes,
--    get_active_featured_promo_codes, tg_validate_booking_service) ignores
--    cancelled bookings that never had money held or captured.
--
-- 3) expire_unpaid_confirmed_bookings: after the row is locked, checks again
--    (fresh snapshot) that no money is held and no payment was captured
--    before cancelling. Everything else is unchanged.
-- ============================================================

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- True when money was ever held or captured for the booking (card, wallet
-- capture, a transfer receipt waiting for review, or a refund after capture).
CREATE OR REPLACE FUNCTION public.booking_money_taken(p_booking_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.booking_money_held(p_booking_id)
    OR EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.booking_id = p_booking_id
        AND p.status IN ('authorized', 'captured', 'partially_refunded', 'refunded')
    )
$$;
REVOKE ALL ON FUNCTION public.booking_money_taken(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_money_taken(uuid) TO service_role;

-- first_booking_only: a cancelled booking that never had money taken does
-- not count as an earlier booking.
CREATE OR REPLACE FUNCTION public.promo_customer_has_prior_booking(p_customer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.customer_id = p_customer_id
      AND (b.status <> 'cancelled' OR public.booking_money_taken(b.id))
  )
$$;
REVOKE ALL ON FUNCTION public.promo_customer_has_prior_booking(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promo_customer_has_prior_booking(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 1a. ledger_apply_booking_shares
--     From 20261210170000_tutor_funded_refunds_promo_subsidy.sql; one block
--     added in the cash branch (wallet part credited to the provider).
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
        v_promo_subsidy, NULL, v_promo_key, NULL, NULL
      );
    END IF;
    -- Round 7: the customer paid part (or all) of this cash booking from the
    -- Famy wallet at checkout, so the provider collected only the rest. Famy
    -- holds the wallet amount and owes it to the provider: credit it once per
    -- booking (note + idempotency key), unless it went back to the customer.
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

REVOKE ALL ON FUNCTION public.ledger_apply_booking_shares(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_apply_booking_shares(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 1b. restore_customer_wallet_checkout_debit
--     From 20261123230500_codex_round4_wallet_refund.sql (grants from
--     20261125160000_wallet_internal_rpc_lockdown.sql).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_customer_wallet_checkout_debit(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pay record;
  v_spend numeric;
  v_key text;
  v_reverse_key text;
  v_booking public.bookings%ROWTYPE;
  v_entry_id uuid;
BEGIN
  -- Round 7: lock the booking, then take the same per-booking lock as
  -- ledger_apply_booking_shares, so a wallet release and a provider credit
  -- for the same booking always run one after the other and see each other.
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('famy_ledger_booking:' || p_booking_id::text, 0));

  -- Round 7: on a completed booking the wallet part belongs to the provider
  -- (ledger_apply_booking_shares credits it). Never give it back as well.
  IF v_booking.status = 'completed'
     OR EXISTS (
       SELECT 1 FROM public.provider_ledger_entries e
       WHERE e.booking_id = p_booking_id
         AND e.kind = 'adjustment'
         AND e.direction = 'credit'
         AND (e.note = 'wallet_checkout:' || p_booking_id::text
              OR e.idempotency_key = 'wallet_checkout:' || p_booking_id::text)
     ) THEN
    RETURN;
  END IF;

  PERFORM public.lock_customer_wallet(v_booking.customer_id);

  FOR v_pay IN
    SELECT id, customer_id, metadata
    FROM public.payments
    WHERE booking_id = p_booking_id
      -- Round 7: the wallet part of a CASH row (pending, or captured by the
      -- wallet alone) is owed to the provider once the visit happens, so it
      -- comes back only when the booking is cancelled. Not during a no-show
      -- that may still be resolved as completed, and not when another
      -- payment attempt (a card) is rejected on a live booking.
      -- Online and transfer rows keep the earlier rule (pending or rejected).
      AND (
        (COALESCE(payment_method_type, '') <> 'cash' AND status IN ('pending', 'rejected'))
        OR (COALESCE(payment_method_type, '') = 'cash' AND status = 'rejected')
        OR (
          COALESCE(payment_method_type, '') = 'cash'
          AND status IN ('pending', 'captured')
          AND v_booking.status = 'cancelled'
        )
      )
      AND COALESCE((metadata->>'wallet_checkout_released')::numeric, 0) <= 0.009
  LOOP
    v_spend := COALESCE(
      (v_pay.metadata->>'wallet_applied')::numeric,
      (v_pay.metadata->'wallet_checkout'->>'wallet_spent')::numeric,
      (v_pay.metadata->>'wallet_checkout_spend')::numeric,
      0
    );
    IF v_spend <= 0 THEN
      CONTINUE;
    END IF;

    v_key := 'checkout_spend:' || v_pay.id::text;
    IF NOT EXISTS (
      SELECT 1 FROM public.customer_wallet_entries e
      WHERE e.idempotency_key = v_key AND e.direction = 'debit'
    ) THEN
      CONTINUE;
    END IF;

    v_reverse_key := 'checkout_release:' || v_pay.id::text;
    v_entry_id := public.customer_wallet_insert_entry(
      v_booking.customer_id,
      'credit',
      v_spend,
      'checkout_release',
      p_booking_id,
      v_pay.id,
      NULL,
      v_reverse_key,
      jsonb_build_object('reason', 'unpaid_checkout_cancelled')
    );

    IF v_entry_id IS NOT NULL THEN
      PERFORM set_config('app.wallet_checkout_adjust', 'on', true);
      UPDATE public.payments
      SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'wallet_checkout_released', v_spend,
        'wallet_checkout_released_at', now()
      )
      WHERE id = v_pay.id;
      PERFORM set_config('app.wallet_checkout_adjust', 'off', true);
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.restore_customer_wallet_checkout_debit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_customer_wallet_checkout_debit(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 1c. admin_resolve_no_show
--     From 20261122110000_carry_fee_reconcile_and_lock_order.sql.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_resolve_no_show(
  p_report_id uuid, p_status text, p_admin_notes text DEFAULT NULL, p_booking_status text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_booking_id uuid;
  v_customer uuid;
  v_report public.no_show_reports%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('info_requested', 'resolved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid no-show report status.' USING ERRCODE = '23514';
  END IF;

  SELECT booking_id INTO v_booking_id FROM public.no_show_reports WHERE id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No-show report not found.' USING ERRCODE = '42501';
  END IF;
  SELECT customer_id INTO v_customer FROM public.bookings WHERE id = v_booking_id;

  -- Round 7: closing a report must settle a booking still in no_show (same
  -- rule as admin_resolve_dispute). A booking left in no_show for ever would
  -- strand the wallet part of a cash checkout, which only comes back on cancel.
  IF p_status IN ('resolved', 'rejected') AND p_booking_status IS NULL THEN
    IF (SELECT b.status FROM public.bookings b WHERE b.id = v_booking_id FOR UPDATE) = 'no_show' THEN
      RAISE EXCEPTION 'A booking outcome (completed or cancelled) is required to resolve or reject a no-show report.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_booking_status IS NOT NULL THEN
    IF p_status NOT IN ('resolved', 'rejected') THEN
      RAISE EXCEPTION 'Booking status can only be set when resolving or rejecting a no-show report.' USING ERRCODE = '23514';
    END IF;
    IF p_booking_status NOT IN ('completed', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid booking resolution status.' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM public.bookings WHERE id = v_booking_id FOR UPDATE;
    PERFORM public.lock_customer_debts(v_customer);
    PERFORM set_config('app.no_show_resolution_in_progress', 'on', true);
    UPDATE public.bookings SET status = p_booking_status::public.booking_status
      WHERE id = v_booking_id AND status = 'no_show';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Booking is no longer in no-show status.' USING ERRCODE = '23514';
    END IF;
    -- Round 7: same as cancel_booking(). When Famy holds no money, the wallet
    -- amount reserved at checkout goes back to the customer. A no-show fee
    -- stays a customer debt (tg_record_customer_fee_debt), as before.
    IF p_booking_status = 'cancelled' AND NOT public.booking_money_held(v_booking_id) THEN
      PERFORM public.restore_customer_wallet_checkout_debit(v_booking_id);
    END IF;
  ELSE
    PERFORM public.lock_customer_debts(v_customer);
  END IF;

  SELECT * INTO v_report FROM public.no_show_reports WHERE id = p_report_id FOR UPDATE;
  IF v_report.status IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION 'This no-show report has already been closed.' USING ERRCODE = '23514';
  END IF;

  IF p_status IN ('resolved', 'rejected') AND (p_admin_notes IS NULL OR btrim(p_admin_notes) = '') THEN
    RAISE EXCEPTION 'Resolution notes are required to resolve or reject a no-show report.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.no_show_reports SET
    status = p_status,
    admin_notes = COALESCE(NULLIF(btrim(p_admin_notes), ''), admin_notes),
    resolved_by = CASE WHEN p_status IN ('resolved', 'rejected') THEN v_uid ELSE resolved_by END,
    resolved_at = CASE WHEN p_status IN ('resolved', 'rejected') THEN now() ELSE resolved_at END,
    updated_at = now()
  WHERE id = p_report_id;

  RETURN p_report_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_resolve_no_show(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_no_show(uuid, text, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 1d. admin_resolve_dispute
--     From 20261210150000_dispute_outcome_and_contact_filter.sql.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_resolve_dispute(
  p_dispute_id uuid,
  p_status text,
  p_admin_notes text DEFAULT NULL::text,
  p_booking_status text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_dispute RECORD;
  v_booking_status public.booking_status;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('info_requested', 'resolved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid dispute status.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispute not found.' USING ERRCODE = '42501'; END IF;
  IF v_dispute.status IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION 'This dispute has already been closed.' USING ERRCODE = '23514';
  END IF;

  IF p_status IN ('resolved', 'rejected') AND (p_admin_notes IS NULL OR btrim(p_admin_notes) = '') THEN
    RAISE EXCEPTION 'Resolution notes are required to resolve or reject a dispute.' USING ERRCODE = '23514';
  END IF;

  IF p_status IN ('resolved', 'rejected') AND p_booking_status IS NULL THEN
    SELECT status INTO v_booking_status
      FROM public.bookings WHERE id = v_dispute.booking_id FOR UPDATE;
    IF v_booking_status = 'disputed' THEN
      RAISE EXCEPTION 'A booking outcome (completed or cancelled) is required to resolve or reject a dispute.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_booking_status IS NOT NULL THEN
    IF p_status NOT IN ('resolved', 'rejected') THEN
      RAISE EXCEPTION 'Booking status can only be set when resolving or rejecting a dispute.' USING ERRCODE = '23514';
    END IF;
    IF p_booking_status NOT IN ('completed', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid booking resolution status.' USING ERRCODE = '23514';
    END IF;
    PERFORM set_config('app.dispute_resolution_in_progress', 'on', true);
    UPDATE public.bookings SET status = p_booking_status::public.booking_status
      WHERE id = v_dispute.booking_id AND status = 'disputed';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Booking is no longer in disputed status.' USING ERRCODE = '23514';
    END IF;
    -- Round 7: same as cancel_booking(). When Famy holds no money, the wallet
    -- amount reserved at checkout goes back to the customer.
    IF p_booking_status = 'cancelled' AND NOT public.booking_money_held(v_dispute.booking_id) THEN
      PERFORM public.restore_customer_wallet_checkout_debit(v_dispute.booking_id);
    END IF;
  END IF;

  UPDATE public.disputes SET
    status = p_status,
    admin_notes = COALESCE(NULLIF(btrim(p_admin_notes), ''), admin_notes),
    resolved_by = CASE WHEN p_status IN ('resolved', 'rejected') THEN v_uid ELSE resolved_by END,
    resolved_at = CASE WHEN p_status IN ('resolved', 'rejected') THEN now() ELSE resolved_at END,
    updated_at = now()
  WHERE id = p_dispute_id;

  RETURN p_dispute_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_resolve_dispute(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_dispute(uuid, text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2a. Promo release when a booking ends before any money was taken
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_booking_promo_release()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_promo_id uuid;
BEGIN
  IF NEW.status IS DISTINCT FROM 'cancelled'
     OR OLD.status IS NOT DISTINCT FROM NEW.status
     OR OLD.status NOT IN ('pending', 'confirmed', 'on_the_way', 'arrived') THEN
    RETURN NEW;
  END IF;
  IF public.booking_money_taken(NEW.id) THEN
    RETURN NEW;
  END IF;

  -- Deleting the row makes this idempotent: a second run finds nothing.
  DELETE FROM public.promo_code_redemptions
  WHERE booking_id = NEW.id
  RETURNING promo_code_id INTO v_promo_id;

  IF v_promo_id IS NOT NULL THEN
    UPDATE public.promo_codes
    SET usage_count = GREATEST(usage_count - 1, 0)
    WHERE id = v_promo_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_booking_promo_release() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_booking_promo_release ON public.bookings;
CREATE TRIGGER trg_booking_promo_release
  AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW
  WHEN (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.promo_code_id IS NOT NULL)
  EXECUTE FUNCTION public.tg_booking_promo_release();

-- ---------------------------------------------------------------------------
-- 2b. validate_promo_code
--     From 20261208213000_checkout_wallet_promo_lifecycle.sql; only the
--     first_booking_only check changes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_promo_code(
  p_code text,
  p_service_id uuid,
  p_subtotal numeric,
  p_service_mode text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_promo RECORD;
  v_service RECORD;
  v_discount numeric(10,2);
  v_customer uuid := auth.uid();
  v_used_by_customer int;
  v_mode text := CASE
    WHEN p_service_mode IN ('online', 'in_person') THEN p_service_mode
    ELSE NULL
  END;
BEGIN
  IF v_customer IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'auth_required');
  END IF;
  IF p_code IS NULL OR btrim(p_code) = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  SELECT * INTO v_promo FROM public.promo_codes WHERE code = upper(btrim(p_code));
  IF NOT FOUND OR v_promo.archived_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  IF NOT v_promo.is_active THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'inactive');
  END IF;
  IF v_promo.starts_at IS NOT NULL AND now() < v_promo.starts_at THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_started');
  END IF;
  IF v_promo.expires_at IS NOT NULL AND now() > v_promo.expires_at THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF v_promo.total_usage_limit IS NOT NULL AND v_promo.usage_count >= v_promo.total_usage_limit THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'exhausted');
  END IF;

  IF v_mode IS NOT NULL AND v_promo.applicable_mode <> 'all' AND v_promo.applicable_mode <> v_mode THEN
    RETURN jsonb_build_object(
      'ok', false,
      'reason', CASE v_promo.applicable_mode
        WHEN 'online' THEN 'mode_online_only'
        ELSE 'mode_in_person_only'
      END
    );
  END IF;

  IF p_subtotal IS NULL OR p_subtotal < v_promo.minimum_booking_amount THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'min_total');
  END IF;

  IF v_promo.usage_limit_per_customer IS NOT NULL THEN
    SELECT count(*) INTO v_used_by_customer FROM public.promo_code_redemptions
      WHERE promo_code_id = v_promo.id AND customer_id = v_customer;
    IF v_used_by_customer >= v_promo.usage_limit_per_customer THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'customer_limit');
    END IF;
  END IF;

  IF v_promo.first_booking_only AND public.promo_customer_has_prior_booking(v_customer) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'first_booking_only');
  END IF;

  IF v_promo.applicable_scope = 'services' THEN
    IF p_service_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.promo_code_services WHERE promo_code_id = v_promo.id AND service_id = p_service_id
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_applicable');
    END IF;
  ELSIF v_promo.applicable_scope = 'categories' THEN
    IF p_service_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_applicable');
    END IF;
    SELECT * INTO v_service FROM public.services WHERE id = p_service_id;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.promo_code_categories WHERE promo_code_id = v_promo.id AND category_id = v_service.category_id
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_applicable');
    END IF;
  END IF;

  v_discount := CASE v_promo.discount_type
    WHEN 'fixed' THEN v_promo.discount_value
    ELSE round(p_subtotal * v_promo.discount_value / 100.0, 2)
  END;
  IF v_promo.maximum_discount IS NOT NULL THEN
    v_discount := LEAST(v_discount, v_promo.maximum_discount);
  END IF;
  v_discount := GREATEST(LEAST(v_discount, p_subtotal), 0);

  RETURN jsonb_build_object(
    'ok', true,
    'promo_code_id', v_promo.id,
    'code', v_promo.code,
    'discount_type', v_promo.discount_type,
    'discount_value', v_promo.discount_value,
    'discount_amount', v_discount,
    'description_en', v_promo.description_en,
    'description_ar', v_promo.description_ar,
    'applicable_mode', v_promo.applicable_mode
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_promo_code(text, uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_promo_code(text, uuid, numeric, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2c. get_checkout_promo_codes
--     From 20261208213000_checkout_wallet_promo_lifecycle.sql; only the
--     first_booking_only check changes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_checkout_promo_codes(
  p_service_id uuid,
  p_service_mode text,
  p_subtotal numeric
)
RETURNS TABLE (
  id uuid,
  code text,
  description_en text,
  description_ar text,
  discount_type text,
  discount_value numeric,
  minimum_booking_amount numeric,
  expires_at timestamptz,
  applicable_mode text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_customer uuid := auth.uid();
  v_mode text := CASE
    WHEN p_service_mode IN ('online', 'in_person') THEN p_service_mode
    ELSE NULL
  END;
  v_service public.services%ROWTYPE;
BEGIN
  IF v_customer IS NULL THEN
    RETURN;
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service FROM public.services WHERE id = p_service_id;
  END IF;

  RETURN QUERY
  SELECT
    pc.id,
    pc.code,
    pc.description_en,
    pc.description_ar,
    pc.discount_type,
    pc.discount_value,
    pc.minimum_booking_amount,
    pc.expires_at,
    pc.applicable_mode
  FROM public.promo_codes pc
  WHERE pc.is_featured = true
    AND pc.is_active = true
    AND pc.archived_at IS NULL
    AND (pc.starts_at IS NULL OR now() >= pc.starts_at)
    AND (pc.expires_at IS NULL OR now() <= pc.expires_at)
    AND (pc.total_usage_limit IS NULL OR pc.usage_count < pc.total_usage_limit)
    AND (p_subtotal IS NULL OR p_subtotal >= pc.minimum_booking_amount)
    AND (
      v_mode IS NULL
      OR pc.applicable_mode = 'all'
      OR pc.applicable_mode = v_mode
    )
    AND (
      pc.usage_limit_per_customer IS NULL
      OR (
        SELECT count(*)::int
        FROM public.promo_code_redemptions pcr
        WHERE pcr.promo_code_id = pc.id
          AND pcr.customer_id = v_customer
      ) < pc.usage_limit_per_customer
    )
    AND (
      NOT pc.first_booking_only
      OR NOT public.promo_customer_has_prior_booking(v_customer)
    )
  AND (
    pc.applicable_scope = 'all'
    OR (
      pc.applicable_scope = 'services'
      AND p_service_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.promo_code_services pcs
        WHERE pcs.promo_code_id = pc.id AND pcs.service_id = p_service_id
      )
    )
    OR (
      pc.applicable_scope = 'categories'
      AND p_service_id IS NOT NULL
      AND v_service.id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.promo_code_categories pcc
        WHERE pcc.promo_code_id = pc.id AND pcc.category_id = v_service.category_id
      )
    )
  )
  ORDER BY pc.expires_at NULLS LAST, pc.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_checkout_promo_codes(uuid, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_checkout_promo_codes(uuid, text, numeric) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2d. get_active_featured_promo_codes
--     From 20261208213000_checkout_wallet_promo_lifecycle.sql; only the
--     first_booking_only check changes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_active_featured_promo_codes()
RETURNS TABLE (
  id uuid,
  code text,
  description_en text,
  description_ar text,
  discount_type text,
  discount_value numeric,
  minimum_booking_amount numeric,
  expires_at timestamptz,
  applicable_mode text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_customer uuid := auth.uid();
BEGIN
  IF v_customer IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    pc.id,
    pc.code,
    pc.description_en,
    pc.description_ar,
    pc.discount_type,
    pc.discount_value,
    pc.minimum_booking_amount,
    pc.expires_at,
    pc.applicable_mode
  FROM public.promo_codes pc
  WHERE pc.is_featured = true
    AND pc.is_active = true
    AND pc.archived_at IS NULL
    AND (pc.starts_at IS NULL OR now() >= pc.starts_at)
    AND (pc.expires_at IS NULL OR now() <= pc.expires_at)
    AND (pc.total_usage_limit IS NULL OR pc.usage_count < pc.total_usage_limit)
    AND (
      pc.usage_limit_per_customer IS NULL
      OR (
        SELECT count(*)::int
        FROM public.promo_code_redemptions pcr
        WHERE pcr.promo_code_id = pc.id
          AND pcr.customer_id = v_customer
      ) < pc.usage_limit_per_customer
    )
    AND (
      NOT pc.first_booking_only
      OR NOT public.promo_customer_has_prior_booking(v_customer)
    )
  ORDER BY pc.expires_at NULLS LAST, pc.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_featured_promo_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_featured_promo_codes() TO authenticated;

-- ---------------------------------------------------------------------------
-- 2e. tg_validate_booking_service
--     Its live definition is the one in 20261128130000_quran_music_categories.sql
--     as later patched in place (20261129170000 languages, 20261201190000
--     babysitting, 20261206130000 elder care), so it is patched the same way:
--     only the first_booking_only check changes. Re-runnable (marker check);
--     fails loudly when the anchor is not found exactly once.
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_def text;
  v_marker constant text := 'public.promo_customer_has_prior_booking(NEW.customer_id)';
  v_old constant text :=
    E'    IF v_promo.first_booking_only\n'
    || E'       AND EXISTS (\n'
    || E'         SELECT 1 FROM public.bookings\n'
    || E'         WHERE customer_id = NEW.customer_id\n'
    || E'       ) THEN\n';
  v_new constant text :=
    E'    IF v_promo.first_booking_only\n'
    || E'       AND public.promo_customer_has_prior_booking(NEW.customer_id) THEN\n';
BEGIN
  v_def := pg_get_functiondef('public.tg_validate_booking_service()'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'round 7: tg_validate_booking_service first_booking_only anchor not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;
REVOKE EXECUTE ON FUNCTION public.tg_validate_booking_service() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. expire_unpaid_confirmed_bookings
--    From 20261212170000_chat_filter_expiry_round6.sql; one re-check added
--    before the cancel. Notifications and app.unpaid_expiry_in_progress are
--    unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_unpaid_confirmed_bookings()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_settings record;
  v_row RECORD;
  v_deadline timestamptz;
  v_confirmed_at timestamptz;
  v_before_start timestamptz;
  v_rejected_at timestamptz;
  v_provider_user uuid;
  v_count integer := 0;
  v_updated integer;
BEGIN
  SELECT * INTO v_settings FROM public.booking_expiry_settings() LIMIT 1;

  FOR v_row IN
    SELECT b.*
    FROM public.bookings b
    WHERE b.service_mode = 'online'
      AND b.status = 'confirmed'
      AND NOT EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.booking_id = b.id
          AND p.status = 'captured'
          AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
      )
      -- A transfer receipt waiting for review is money held: never expire it.
      AND NOT public.booking_money_held(b.id)
    ORDER BY b.start_at, b.id
    FOR UPDATE SKIP LOCKED
  LOOP
    v_confirmed_at := COALESCE(v_row.status_changed_at, v_row.created_at);
    v_before_start := v_row.start_at
      - (v_settings.confirmed_unpaid_minutes_before_start * interval '1 minute');
    v_deadline := LEAST(
      v_confirmed_at + (v_settings.confirmed_unpaid_hours_after_confirm * interval '1 hour'),
      v_before_start
    );
    -- At least 30 minutes to pay after the tutor confirms, never after the start.
    v_deadline := LEAST(
      GREATEST(v_deadline, v_confirmed_at + interval '30 minutes'),
      v_row.start_at
    );

    -- A rejected transfer receipt gives the customer 2 hours to pay again,
    -- never past the before-start margin.
    SELECT max(p.reviewed_at) INTO v_rejected_at
    FROM public.payments p
    WHERE p.booking_id = v_row.id
      AND p.status = 'rejected'
      AND p.payment_method_type = 'manual_transfer';
    IF v_rejected_at IS NOT NULL THEN
      v_deadline := GREATEST(
        v_deadline,
        LEAST(v_rejected_at + interval '2 hours', v_before_start)
      );
    END IF;

    IF now() < v_deadline THEN
      CONTINUE;
    END IF;

    -- Round 7: the candidate query ran on an older snapshot. Now that the row
    -- is locked, check again that no payment was captured and no money is
    -- held (a receipt sent or a card paid meanwhile) before cancelling.
    PERFORM 1 FROM public.bookings b
    WHERE b.id = v_row.id AND b.status = 'confirmed'
    FOR UPDATE;
    IF NOT FOUND
       OR public.booking_money_held(v_row.id)
       OR EXISTS (
         SELECT 1 FROM public.payments p
         WHERE p.booking_id = v_row.id
           AND p.status = 'captured'
           AND COALESCE(p.payment_method_type, '') IN ('online', 'manual_transfer')
       ) THEN
      CONTINUE;
    END IF;

    PERFORM set_config('app.audit_reason', 'unpaid_confirmed_expired', true);
    -- tg_booking_notify skips its generic cancel notification; ours follow.
    PERFORM set_config('app.unpaid_expiry_in_progress', 'on', true);
    UPDATE public.bookings
    SET status = 'cancelled',
        cancellation_reason = 'Payment deadline passed before the online lesson.',
        cancelled_at = now(),
        cancelled_by = NULL,
        status_changed_at = now(),
        status_changed_by = NULL
    WHERE id = v_row.id AND status = 'confirmed';

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    PERFORM set_config('app.unpaid_expiry_in_progress', 'off', true);
    IF v_updated > 0 THEN
      PERFORM public.restore_customer_wallet_checkout_debit(v_row.id);

      INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
      VALUES (
        v_row.customer_id, 'booking_cancelled', 'booking',
        'Payment time ended, booking cancelled',
        'We did not receive your payment before the deadline, so we cancelled this booking. You can book a new time.',
        'Payment time ended, booking cancelled', 'انتهت مهلة الدفع فألغينا الحجز',
        'We did not receive your payment before the deadline, so we cancelled this booking. You can book a new time.',
        'لم يصلنا الدفع قبل نهاية المهلة، ويمكنك حجز موعد جديد',
        jsonb_build_object('booking_id', v_row.id, 'reason', 'unpaid_expired'),
        '/online/lessons/' || v_row.id, v_row.id
      );

      SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_row.provider_id;
      IF v_provider_user IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link, booking_id)
        VALUES (
          v_provider_user, 'booking_cancelled', 'booking',
          'Booking cancelled for non-payment',
          'The customer did not pay before the deadline, so this booking was cancelled automatically.',
          'Booking cancelled for non-payment', 'ألغي الحجز لعدم الدفع',
          'The customer did not pay before the deadline, so this booking was cancelled automatically.',
          'لم يدفع العميل قبل نهاية المهلة، فألغي هذا الحجز تلقائيا',
          jsonb_build_object('booking_id', v_row.id, 'reason', 'unpaid_expired'),
          '/online/lessons/' || v_row.id, v_row.id
        );
      END IF;

      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$function$;


REVOKE ALL ON FUNCTION public.expire_unpaid_confirmed_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_confirmed_bookings() TO service_role;

NOTIFY pgrst, 'reload schema';
