-- Launch money guards (pre-launch audit).
--
-- 1. bookings: a customer or tutor can only write the columns the apps send.
--    bookings_customer_update / bookings_provider_update let a participant UPDATE
--    the whole row through the API. The apps only send status, cancellation_reason,
--    no_show_party, no_show_reason, dispute_reason (web/mobile booking status
--    mutations). A new BEFORE UPDATE trigger, booking_client_column_guard, rejects a
--    direct API change to any other column that no existing guard covers
--    (online_session_outcome, online_participant_minutes, provider_payout_held,
--    currency, payment_id, coupon_id, created_at, deleted_at, idempotency_key,
--    requirement_selections, supervision_mode, ... and any column added later).
--    Columns already guarded by tg_validate_booking_transition and the lock
--    triggers (prices, promo, schedule, lifecycle stamps, teaching snapshot,
--    children/elder-care terms, service mode, carried fees) are left to those
--    guards so their errors stay the same.
--    Trusted callers are detected the same way as tg_guard_profile_identity_fields
--    (20261129210000): the trigger is SECURITY INVOKER, so current_user is
--    'authenticated'/'anon' only for a direct API write. SECURITY DEFINER RPCs
--    (cancel_booking, report_no_show, respond_reschedule, resolvers, cron jobs,
--    webhook RPCs) run as their owner and the service role is 'service_role'.
--    Admins keep direct access (admin pages and bookings_admin_all).
--    The trigger name sorts before every other BEFORE UPDATE trigger on bookings,
--    so it sees the client's row before the transition guard stamps lifecycle
--    columns.
--
-- 2. Online lesson report payout hold is released when the report is closed.
--    report_online_lesson_issue sets bookings.provider_payout_held and, on a
--    completed lesson, debits the tutor share ('lesson_report_hold:<booking>').
--    Nothing cleared it, so the tutor was never paid. Now, when an admin closes
--    the last open report on the booking:
--      rejected                      -> release (the report was not upheld);
--      resolved                      -> release, unless the lesson is completed and
--                                       the customer was refunded for it (lesson
--                                       refund to wallet, online no-show refund, or
--                                       a refunded payment): then the hold stays
--                                       and the tutor share stays withheld.
--    Release = clear provider_payout_held; on a completed lesson add one
--    'adjustment' credit 'lesson_report_release:<booking>' equal to the hold debit,
--    then ledger_apply_booking_shares() (idempotent; applies the share if it was
--    never applied because the report came before completion).
--    A one-time repair applies the same rule to bookings still held with closed
--    reports and no open report (re-runnable: a released booking is no longer held).
--
-- 3. expire_unpaid_confirmed_bookings() runs every 5 minutes through pg_cron.
--
-- 4. providers.hourly_rate and providers.paid_booking_cancellations can no longer be
--    changed directly by a provider (providers_self_update). Same current_user
--    detection; admins and SECURITY DEFINER RPCs (onboarding, price review,
--    cancellation counters) are unaffected. A direct API insert starts the
--    cancellation counter at 0.
--
-- 5. archive_expired_promo_codes() is no longer callable by signed-in users
--    (cron and service_role keep it).
--
-- Not changed here (Product Owner decisions): promo funding on cash bookings,
-- in-person refund policy, wallet forfeiture on account deletion.
--
-- Re-runnable: functions are CREATE OR REPLACE with the same signatures, triggers
-- are dropped and recreated by name, the cron job is unscheduled by name first,
-- and the repair only touches bookings that are still held.

-- ---------------------------------------------------------------------------
-- 1. bookings: direct API writes limited to client columns
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_guard_booking_client_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_changed text[];
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NOT NULL AND public.has_role(v_uid, 'admin') IS TRUE THEN
    RETURN NEW;
  END IF;

  SELECT array_agg(n.key ORDER BY n.key)
  INTO v_changed
  FROM jsonb_each(to_jsonb(NEW)) AS n(key, value)
  WHERE n.value IS DISTINCT FROM (to_jsonb(OLD) -> n.key)
    AND n.key <> ALL (ARRAY[
      -- Written by the apps.
      'status', 'cancellation_reason', 'no_show_party', 'no_show_reason',
      'dispute_reason', 'updated_at',
      -- Guarded by tg_validate_booking_transition (rejected or reset to OLD).
      'customer_id', 'provider_id', 'service_id', 'address_id', 'family_member_id',
      'price_subtotal', 'price_discount', 'price_total', 'price_platform_fee', 'price_vat',
      'price_extras_total', 'price_travel_fee', 'price_commission_percent',
      'price_commission_amount', 'price_provider_net',
      'promo_code_id', 'promo_code', 'promo_discount_type', 'promo_discount_value',
      'promo_description_en', 'promo_description_ar',
      'start_at', 'end_at', 'session_started_at', 'session_ended_at',
      'status_changed_at', 'status_changed_by', 'completion_requested_at', 'completed_at',
      'cancelled_at', 'cancelled_by', 'no_show_reported_by', 'disputed_at',
      'dispute_resolved_at', 'dispute_resolved_by', 'arrival_confirmed_at',
      'arrival_confirmed_by',
      -- Guarded by the booking lock triggers.
      'price_commission_regular_percent', 'carried_fees_amount', 'service_mode',
      'teaching_capability_id', 'teaching_subject_code', 'teaching_subject_name_en',
      'teaching_subject_name_ar', 'teaching_curriculum_code', 'teaching_curriculum_name_en',
      'teaching_curriculum_name_ar', 'teaching_level_code', 'teaching_level_name_en',
      'teaching_level_name_ar', 'session_duration_min',
      'child_count', 'extra_child_price_per_hour', 'babysitting_details',
      'caregiver_gender_preference', 'elder_care_details'
    ]);

  IF v_changed IS NOT NULL THEN
    RAISE EXCEPTION 'BOOKING_FIELD_LOCKED: These booking fields cannot be changed directly: %',
      array_to_string(v_changed, ', ')
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_guard_booking_client_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS booking_client_column_guard ON public.bookings;
CREATE TRIGGER booking_client_column_guard
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_booking_client_columns();

-- ---------------------------------------------------------------------------
-- 2. Release the lesson-report payout hold
-- ---------------------------------------------------------------------------
-- Internal: callers are admin_resolve_online_lesson_issue and the repair below.
-- p_report_rejected: the last report was rejected (not upheld), so the hold is
-- released even if the customer was refunded.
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
  -- Row lock first, then the ledger lock, in the same order as the completion
  -- path (advisory locks are re-entrant).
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
           -- admin_lesson_refund is a Famy-funded goodwill credit: the tutor keeps the share.
           AND w.reason = 'online_no_show_refund'
       )
       OR EXISTS (
         SELECT 1 FROM public.payments p
         WHERE p.booking_id = p_booking_id
           AND p.status IN ('refunded', 'partially_refunded')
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
      v_b.provider_id,
      p_booking_id,
      'adjustment',
      'credit',
      v_hold,
      NULL,
      v_release_key,
      NULL,
      NULL
    );
  END IF;

  -- Applies the share if the report came before completion (idempotent).
  PERFORM public.ledger_apply_booking_shares(p_booking_id);

  RETURN 'released';
END;
$$;

REVOKE ALL ON FUNCTION public.online_lesson_release_payout_hold(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.online_lesson_release_payout_hold(uuid, boolean) TO service_role;

-- Latest full definition: 20261125190000_admin_audit_batch.sql (matches Production).
-- Same signature, owner and grants; only the release call is added at the end.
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
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid issue status.' USING ERRCODE = '23514';
  END IF;
  IF p_admin_notes IS NULL OR btrim(p_admin_notes) = '' THEN
    RAISE EXCEPTION 'Admin notes are required to close an issue.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.online_lesson_issue_reports r
  SET
    status = p_status,
    admin_notes = btrim(p_admin_notes),
    resolved_at = now(),
    resolved_by = auth.uid()
  WHERE r.id = p_id
    AND r.status = 'open'
  RETURNING r.booking_id INTO v_booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open online lesson issue not found.' USING ERRCODE = '42501';
  END IF;

  -- Last open report on the booking closed: release the tutor payout hold.
  PERFORM public.online_lesson_release_payout_hold(v_booking_id, p_status = 'rejected');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_online_lesson_issue(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_online_lesson_issue(uuid, text, text) TO authenticated;

-- One-time repair: bookings still held although every report on them is closed.
-- "Rejected" only when every closed report on the booking was rejected.
DO $repair$
DECLARE
  v_row record;
  v_result text;
BEGIN
  FOR v_row IN
    SELECT b.id,
           bool_and(r.status = 'rejected') AS all_rejected
    FROM public.bookings b
    JOIN public.online_lesson_issue_reports r ON r.booking_id = b.id
    WHERE b.provider_payout_held IS TRUE
    GROUP BY b.id
    HAVING bool_and(r.status <> 'open')
    ORDER BY b.id
  LOOP
    v_result := public.online_lesson_release_payout_hold(v_row.id, v_row.all_rejected);
    RAISE NOTICE 'lesson report hold repair: booking % -> %', v_row.id, v_result;
  END LOOP;
END;
$repair$;

-- ---------------------------------------------------------------------------
-- 3. Schedule expire_unpaid_confirmed_bookings() every 5 minutes
-- ---------------------------------------------------------------------------
DO $cron$
BEGIN
  IF to_regnamespace('cron') IS NULL THEN
    RAISE NOTICE 'pg_cron unavailable; schedule expire_unpaid_confirmed_bookings() externally.';
    RETURN;
  END IF;

  PERFORM cron.unschedule(j.jobname)
  FROM cron.job j
  WHERE j.jobname = 'famy-expire-unpaid-confirmed-bookings';

  PERFORM cron.schedule(
    'famy-expire-unpaid-confirmed-bookings',
    '*/5 * * * *',
    $job$SELECT public.expire_unpaid_confirmed_bookings();$job$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped (%); schedule expire_unpaid_confirmed_bookings() every 5 minutes externally.', SQLERRM;
END;
$cron$;

-- ---------------------------------------------------------------------------
-- 4. providers: hourly rate and paid-cancellation counter locked for providers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_guard_provider_money_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NOT NULL AND public.has_role(v_uid, 'admin') IS TRUE THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.paid_booking_cancellations := 0;
    RETURN NEW;
  END IF;

  IF NEW.hourly_rate IS DISTINCT FROM OLD.hourly_rate THEN
    RAISE EXCEPTION 'PROVIDER_FIELD_LOCKED: The hourly rate changes through a price change request.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.paid_booking_cancellations IS DISTINCT FROM OLD.paid_booking_cancellations THEN
    RAISE EXCEPTION 'PROVIDER_FIELD_LOCKED: The cancellation count cannot be changed directly.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_guard_provider_money_fields() FROM PUBLIC, anon, authenticated;

-- Named to fire after trg_guard_provider_onboarding_fields, so an application under
-- review keeps its "read-only" error.

DROP TRIGGER IF EXISTS trg_guard_provider_rate_fields ON public.providers;
CREATE TRIGGER trg_guard_provider_rate_fields
  BEFORE INSERT OR UPDATE ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_provider_money_fields();

-- ---------------------------------------------------------------------------
-- 5. archive_expired_promo_codes(): cron and service role only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.archive_expired_promo_codes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.archive_expired_promo_codes() TO service_role;

NOTIFY pgrst, 'reload schema';
