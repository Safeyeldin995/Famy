-- Round 9 database fixes.
--
-- 1) settings.booking_expiry: an admin save keeps the keys it does not send.
--    The admin form sent only pending_ttl_hours, min_hours_before_start and
--    auto_complete_hours, and the upsert replaced the whole object. That dropped
--    completion_auto_from (booking_expiry_settings() then falls back to now(), so
--    auto_complete_bookings() stops completing anything) and the
--    confirmed-unpaid deadlines. The client now merges before saving; this
--    trigger is defence in depth. A client upsert on the existing row is
--    INSERT ... ON CONFLICT (key) DO UPDATE, which fires this BEFORE UPDATE
--    trigger, so the merge applies to it too.
--    Latest definition: 20261125190000_admin_audit_batch.sql.
--
-- 2) A saved address used by a booking can be deleted. bookings.address_id and
--    booking_locations.address_id are ON DELETE SET NULL; the cascaded UPDATEs
--    were refused by tg_validate_booking_transition (address is part of the
--    locked identity) and by the booking_locations immutability trigger. Both
--    now allow exactly that cascade: address_id from a value to NULL, the
--    address row already deleted, and nothing else changed. Every other rule
--    is kept. The booking keeps its booking_locations snapshot (label, city,
--    area, street, building, floor, apartment, compound, landmark, notes,
--    lat/lng), which is what booking screens read.
--    A customer can delete an address only once every booking on it is
--    terminal (completed or cancelled): BEFORE DELETE guard with the stable
--    code ADDRESS_IN_USE_BY_OPEN_BOOKING (2c). Service role, account
--    anonymization and admins are not blocked.
--    Latest definitions:
--      tg_validate_booking_transition        20261116120000_cancellation_fee_policy.sql
--                                            + #679 patch in 20261130100000_r5_booking_fixes.sql
--      tg_block_booking_location_mutation    20261021160000_account_deletion_snapshots.sql

-- ===========================================================================
-- 1) settings.booking_expiry merge
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.tg_validate_settings_booking_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_ttl numeric;
  v_min numeric;
  v_old_from timestamptz;
  v_new_from timestamptz;
BEGIN
  IF NEW.key IS DISTINCT FROM 'booking_expiry' THEN
    RETURN NEW;
  END IF;

  IF jsonb_typeof(NEW.value) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'booking_expiry settings value must be an object.' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.key = 'booking_expiry' THEN
    -- Keep every stored key the writer did not send.
    IF jsonb_typeof(OLD.value) = 'object' THEN
      NEW.value := OLD.value || NEW.value;
    END IF;

    -- completion_auto_from is never dropped: a missing, null or invalid value
    -- keeps the stored one. A valid new timestamp may still replace it.
    IF jsonb_typeof(OLD.value->'completion_auto_from') = 'string' THEN
      BEGIN
        v_old_from := (OLD.value->>'completion_auto_from')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_old_from := NULL;
      END;
    END IF;
    IF jsonb_typeof(NEW.value->'completion_auto_from') = 'string' THEN
      BEGIN
        v_new_from := (NEW.value->>'completion_auto_from')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_new_from := NULL;
      END;
    END IF;
    IF v_old_from IS NOT NULL AND v_new_from IS NULL THEN
      NEW.value := jsonb_set(NEW.value, '{completion_auto_from}', OLD.value->'completion_auto_from');
    END IF;
  END IF;

  IF jsonb_typeof(NEW.value->'pending_ttl_hours') = 'number' THEN
    v_ttl := (NEW.value->>'pending_ttl_hours')::numeric;
  END IF;
  IF jsonb_typeof(NEW.value->'min_hours_before_start') = 'number' THEN
    v_min := (NEW.value->>'min_hours_before_start')::numeric;
  END IF;

  IF v_ttl IS NOT NULL AND v_ttl < 1 THEN
    RAISE EXCEPTION 'booking_expiry.pending_ttl_hours must be at least 1.' USING ERRCODE = '23514';
  END IF;
  IF v_min IS NOT NULL AND v_min < 0 THEN
    RAISE EXCEPTION 'booking_expiry.min_hours_before_start must be at least 0.' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_validate_settings_booking_expiry() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tg_validate_settings_booking_expiry ON public.settings;
CREATE TRIGGER tg_validate_settings_booking_expiry
  BEFORE INSERT OR UPDATE ON public.settings
  FOR EACH ROW
  WHEN (NEW.key = 'booking_expiry')
  EXECUTE FUNCTION public.tg_validate_settings_booking_expiry();

-- ===========================================================================
-- 2a) bookings: allow the address-delete cascade (address_id -> NULL only)
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.tg_validate_booking_transition()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_customer boolean := false;
  v_is_provider boolean := false;
  v_is_admin boolean := false;
  v_allowed boolean := false;
  v_address_cleared boolean := false;
  v_family_member_cleared boolean := false;
  v_changing boolean := (NEW.status IS DISTINCT FROM OLD.status);
  v_admin_override boolean := (current_setting('app.admin_override_in_progress', true) = 'on');
  v_admin_session_times boolean := (current_setting('app.admin_session_times_in_progress', true) = 'on');
  v_dispute_eligible CONSTANT public.booking_status[] := ARRAY[
    'on_the_way', 'arrived', 'arrival_confirmed', 'in_progress', 'completion_requested'
  ]::public.booking_status[];
BEGIN
  IF v_uid IS NULL THEN
    IF current_setting('app.auto_complete_in_progress', true) = 'on'
       AND OLD.status = 'completion_requested'
       AND NEW.status = 'completed' THEN
      NEW.customer_id := OLD.customer_id;
      NEW.provider_id := OLD.provider_id;
      NEW.service_id := OLD.service_id;
      NEW.address_id := OLD.address_id;
      NEW.family_member_id := OLD.family_member_id;
      NEW.price_subtotal := OLD.price_subtotal;
      NEW.price_discount := OLD.price_discount;
      NEW.price_total := OLD.price_total;
      NEW.price_platform_fee := OLD.price_platform_fee;
      NEW.price_vat := OLD.price_vat;
      NEW.price_extras_total := OLD.price_extras_total;
      NEW.price_travel_fee := OLD.price_travel_fee;
      NEW.price_commission_percent := OLD.price_commission_percent;
      NEW.price_commission_amount := OLD.price_commission_amount;
      NEW.price_provider_net := OLD.price_provider_net;
      NEW.promo_code_id := OLD.promo_code_id;
      NEW.promo_code := OLD.promo_code;
      NEW.promo_discount_type := OLD.promo_discount_type;
      NEW.promo_discount_value := OLD.promo_discount_value;
      NEW.promo_description_en := OLD.promo_description_en;
      NEW.promo_description_ar := OLD.promo_description_ar;
      NEW.start_at := OLD.start_at;
      NEW.end_at := OLD.end_at;
      NEW.session_started_at := OLD.session_started_at;
      NEW.session_ended_at := OLD.session_ended_at;
      NEW.session_duration_min := OLD.session_duration_min;
      NEW.arrival_confirmed_at := OLD.arrival_confirmed_at;
      NEW.arrival_confirmed_by := OLD.arrival_confirmed_by;
      NEW.completion_requested_at := OLD.completion_requested_at;
      NEW.completed_at := COALESCE(OLD.completed_at, now());
      NEW.status_changed_at := now();
      NEW.status_changed_by := NULL;
      RETURN NEW;
    END IF;
    RETURN NEW;
  END IF;

  v_is_admin := public.has_role(v_uid, 'admin');

  IF NOT v_admin_session_times AND (
       NEW.session_started_at IS DISTINCT FROM OLD.session_started_at
    OR NEW.session_ended_at IS DISTINCT FROM OLD.session_ended_at
  ) THEN
    RAISE EXCEPTION 'Session timestamps cannot be changed directly.'
      USING ERRCODE = '42501';
  END IF;

  -- Round 9: deleting a saved address sets bookings.address_id to NULL
  -- (ON DELETE SET NULL). Allow exactly that cascaded change: address_id goes
  -- from a value to NULL, the address row is already gone, and no other column
  -- changes. The booking keeps its booking_locations snapshot. Any other
  -- address_id change (another address, or NULL while the address still
  -- exists) is still refused below.
  IF OLD.address_id IS NOT NULL
     AND NEW.address_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.addresses a WHERE a.id = OLD.address_id)
     AND (to_jsonb(NEW) - 'address_id' - 'updated_at') = (to_jsonb(OLD) - 'address_id' - 'updated_at')
  THEN
    v_address_cleared := true;
  END IF;

  -- Account anonymization deletes the customer's family members
  -- (bookings.family_member_id is ON DELETE SET NULL). Allow that cascade only
  -- while the anonymize flag is set. The booking keeps its
  -- booking_family_member_snapshots / booking_children / booking_elders rows.
  IF OLD.family_member_id IS NOT NULL
     AND NEW.family_member_id IS NULL
     AND COALESCE(current_setting('famy.account_anonymize', true), '') = 'on'
  THEN
    v_family_member_cleared := true;
  END IF;

  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.provider_id IS DISTINCT FROM OLD.provider_id
     OR NEW.service_id IS DISTINCT FROM OLD.service_id
     OR (NEW.address_id IS DISTINCT FROM OLD.address_id AND NOT v_address_cleared)
     OR (NEW.family_member_id IS DISTINCT FROM OLD.family_member_id AND NOT v_family_member_cleared)
     OR NEW.price_subtotal IS DISTINCT FROM OLD.price_subtotal
     OR NEW.price_discount IS DISTINCT FROM OLD.price_discount
     OR NEW.price_total IS DISTINCT FROM OLD.price_total
     OR NEW.price_platform_fee IS DISTINCT FROM OLD.price_platform_fee
     OR NEW.price_vat IS DISTINCT FROM OLD.price_vat
     OR NEW.price_extras_total IS DISTINCT FROM OLD.price_extras_total
     OR NEW.price_travel_fee IS DISTINCT FROM OLD.price_travel_fee
     OR NEW.price_commission_percent IS DISTINCT FROM OLD.price_commission_percent
     OR NEW.price_commission_amount IS DISTINCT FROM OLD.price_commission_amount
     OR NEW.price_provider_net IS DISTINCT FROM OLD.price_provider_net
     OR NEW.promo_code_id IS DISTINCT FROM OLD.promo_code_id
     OR NEW.promo_code IS DISTINCT FROM OLD.promo_code
     OR NEW.promo_discount_type IS DISTINCT FROM OLD.promo_discount_type
     OR NEW.promo_discount_value IS DISTINCT FROM OLD.promo_discount_value
     OR NEW.promo_description_en IS DISTINCT FROM OLD.promo_description_en
     OR NEW.promo_description_ar IS DISTINCT FROM OLD.promo_description_ar
  THEN
    RAISE EXCEPTION 'Booking customer, provider, service, address, family member, and pricing cannot be changed after creation.'
      USING ERRCODE = '42501';
  END IF;

  IF (NEW.start_at IS DISTINCT FROM OLD.start_at OR NEW.end_at IS DISTINCT FROM OLD.end_at)
     AND current_setting('app.reschedule_in_progress', true) IS DISTINCT FROM 'on'
  THEN
    RAISE EXCEPTION 'Booking schedule can only be changed through an accepted reschedule request.'
      USING ERRCODE = '42501';
  END IF;

  -- Normal cancellation (pending/confirmed) must go through cancel_booking().
  IF v_changing AND NEW.status = 'cancelled' AND OLD.status IN ('pending', 'confirmed')
     AND current_setting('app.cancellation_in_progress', true) IS DISTINCT FROM 'on'
  THEN
    RAISE EXCEPTION 'Bookings can only be cancelled through the cancel_booking function.'
      USING ERRCODE = '42501';
  END IF;

  IF v_changing THEN
    v_is_customer := (OLD.customer_id = v_uid);
    -- #679 (20261130100000_r5_booking_fixes.sql): online lessons have no travel or arrival steps.
    IF OLD.service_mode = 'online' AND NEW.status IN ('on_the_way', 'arrived', 'arrival_confirmed') THEN
      RAISE EXCEPTION 'BOOKING_ONLINE_NO_TRAVEL_STEPS: Online lessons have no on-the-way or arrival steps.'
        USING ERRCODE = '22023';
    END IF; /* #679 */
    v_is_provider := EXISTS (SELECT 1 FROM public.providers p WHERE p.id = OLD.provider_id AND p.profile_id = v_uid);
    v_is_admin := public.has_role(v_uid, 'admin');

    -- Admin RPC: bypass the transition matrix (not pricing/schedule locks).
    IF v_is_admin AND v_admin_override THEN
      v_allowed := true;
    END IF;

    IF v_is_admin AND (
         (OLD.status = 'disputed' AND NEW.status IN ('completed', 'cancelled') AND current_setting('app.dispute_resolution_in_progress', true) = 'on')
      OR (OLD.status = 'no_show' AND NEW.status IN ('completed', 'cancelled') AND current_setting('app.no_show_resolution_in_progress', true) = 'on')
      OR (OLD.status IN ('pending', 'confirmed') AND NEW.status = 'cancelled')
    ) THEN
      v_allowed := true;
    END IF;

    IF NOT v_allowed AND v_is_provider AND (
         (OLD.status = 'pending' AND NEW.status = 'confirmed')
      OR (OLD.status = 'pending' AND NEW.status = 'cancelled')
      OR (OLD.status = 'confirmed' AND NEW.status = 'on_the_way')
      OR (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
      OR (OLD.status = 'on_the_way' AND NEW.status = 'arrived')
      OR (OLD.status = 'arrival_confirmed' AND NEW.status = 'in_progress')
      OR (OLD.status = 'in_progress' AND NEW.status = 'completion_requested')
    ) THEN
      v_allowed := true;
    END IF;

    -- Customer confirms arrival from arrived by going straight to in_progress.
    -- arrival_confirmed remains only as a legacy source for the provider path.
    IF NOT v_allowed AND v_is_customer AND (
         (OLD.status = 'pending' AND NEW.status = 'cancelled')
      OR (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
      OR (OLD.status = 'arrived' AND NEW.status = 'in_progress')
      -- Legacy step, kept so app versions released before this migration still work.
      OR (OLD.status = 'arrived' AND NEW.status = 'arrival_confirmed')
      OR (OLD.status = 'completion_requested' AND NEW.status = 'completed')
      -- Late cancellation after the provider set off: only through cancel_booking(),
      -- which records the cancellation fee.
      OR (OLD.status IN ('on_the_way', 'arrived') AND NEW.status = 'cancelled'
          AND current_setting('app.cancellation_in_progress', true) = 'on')
    ) THEN
      v_allowed := true;
    END IF;

    -- Dispute: customer or provider, from anywhere in the active lifecycle
    -- through completion_requested, only via open_booking_dispute().
    IF NOT v_allowed AND (v_is_customer OR v_is_provider) AND NEW.status = 'disputed'
       AND OLD.status = ANY(v_dispute_eligible)
       AND current_setting('app.dispute_in_progress', true) = 'on'
    THEN
      v_allowed := true;
    END IF;

    -- No-show: customer reports provider, provider reports customer, only
    -- via report_no_show(). Eligible states unchanged from the pre-Module-1
    -- lifecycle (on_the_way, arrived).
    IF NOT v_allowed AND (
         (v_is_customer AND NEW.no_show_party = 'provider')
      OR (v_is_provider AND NEW.no_show_party = 'customer')
       )
       AND NEW.status = 'no_show'
       AND OLD.status IN ('on_the_way', 'arrived')
       AND current_setting('app.no_show_in_progress', true) = 'on'
    THEN
      v_allowed := true;
    END IF;

    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Booking transition % -> % is not permitted for this user', OLD.status, NEW.status
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Lifecycle timestamps. Clients cannot persist session_* or arrival_confirmed_*.
  -- Admin session-times RPC keeps the three NEW timestamps. Admin status RPC
  -- fills any missing stamps with now() when moving forward. Everyone else is
  -- reset to OLD unless this status change is the one that owns the stamp.
  IF v_is_admin AND v_admin_session_times THEN
    NEW.session_started_at := COALESCE(NEW.session_started_at, OLD.session_started_at);
    NEW.session_ended_at := COALESCE(NEW.session_ended_at, OLD.session_ended_at);
    NEW.arrival_confirmed_at := COALESCE(NEW.arrival_confirmed_at, OLD.arrival_confirmed_at);
    NEW.arrival_confirmed_by := OLD.arrival_confirmed_by;
    NEW.status_changed_at := OLD.status_changed_at;
    NEW.status_changed_by := OLD.status_changed_by;
    NEW.completion_requested_at := OLD.completion_requested_at;
    NEW.completed_at := OLD.completed_at;
    NEW.cancelled_at := OLD.cancelled_at;
    NEW.cancelled_by := OLD.cancelled_by;
    NEW.cancellation_reason := OLD.cancellation_reason;
    NEW.no_show_party := OLD.no_show_party;
    NEW.no_show_reported_by := OLD.no_show_reported_by;
    NEW.no_show_reason := OLD.no_show_reason;
    NEW.disputed_at := OLD.disputed_at;
    NEW.dispute_reason := OLD.dispute_reason;
    NEW.dispute_resolved_at := OLD.dispute_resolved_at;
    NEW.dispute_resolved_by := OLD.dispute_resolved_by;
    RETURN NEW;
  END IF;

  IF v_is_admin AND v_admin_override THEN
    NEW.status_changed_at := CASE WHEN v_changing THEN now() ELSE OLD.status_changed_at END;
    NEW.status_changed_by := CASE WHEN v_changing THEN v_uid ELSE OLD.status_changed_by END;

    IF NEW.status IN ('arrival_confirmed', 'in_progress', 'completion_requested', 'completed') THEN
      NEW.arrival_confirmed_at := COALESCE(OLD.arrival_confirmed_at, now());
      NEW.arrival_confirmed_by := COALESCE(OLD.arrival_confirmed_by, v_uid);
    ELSE
      NEW.arrival_confirmed_at := OLD.arrival_confirmed_at;
      NEW.arrival_confirmed_by := OLD.arrival_confirmed_by;
    END IF;

    IF NEW.status IN ('in_progress', 'completion_requested', 'completed') THEN
      NEW.session_started_at := COALESCE(OLD.session_started_at, now());
    ELSE
      NEW.session_started_at := OLD.session_started_at;
    END IF;

    IF NEW.status IN ('completion_requested', 'completed') THEN
      NEW.session_ended_at := COALESCE(OLD.session_ended_at, now());
      NEW.completion_requested_at := COALESCE(OLD.completion_requested_at, now());
    ELSE
      NEW.session_ended_at := OLD.session_ended_at;
      NEW.completion_requested_at := OLD.completion_requested_at;
    END IF;

    IF NEW.status = 'completed' THEN
      NEW.completed_at := COALESCE(OLD.completed_at, now());
    ELSE
      NEW.completed_at := OLD.completed_at;
    END IF;

    IF v_changing AND NEW.status = 'cancelled' THEN
      NEW.cancelled_at := now(); NEW.cancelled_by := v_uid;
    ELSE
      NEW.cancelled_at := OLD.cancelled_at; NEW.cancelled_by := OLD.cancelled_by; NEW.cancellation_reason := OLD.cancellation_reason;
    END IF;

    IF v_changing AND NEW.status = 'no_show' THEN
      NEW.no_show_reported_by := v_uid;
    ELSE
      NEW.no_show_party := OLD.no_show_party; NEW.no_show_reported_by := OLD.no_show_reported_by; NEW.no_show_reason := OLD.no_show_reason;
    END IF;

    IF v_changing AND NEW.status = 'disputed' THEN
      NEW.disputed_at := now();
    ELSE
      NEW.disputed_at := OLD.disputed_at; NEW.dispute_reason := OLD.dispute_reason;
    END IF;

    IF v_changing AND OLD.status = 'disputed' AND NEW.status IN ('completed', 'cancelled') THEN
      NEW.dispute_resolved_at := now(); NEW.dispute_resolved_by := v_uid;
    ELSE
      NEW.dispute_resolved_at := OLD.dispute_resolved_at; NEW.dispute_resolved_by := OLD.dispute_resolved_by;
    END IF;

    RETURN NEW;
  END IF;

  NEW.status_changed_at := CASE WHEN v_changing THEN now() ELSE OLD.status_changed_at END;
  NEW.status_changed_by := CASE WHEN v_changing THEN v_uid ELSE OLD.status_changed_by END;
  NEW.completion_requested_at := CASE WHEN v_changing AND NEW.status = 'completion_requested' THEN now() ELSE OLD.completion_requested_at END;
  NEW.completed_at := CASE WHEN v_changing AND NEW.status = 'completed' THEN now() ELSE OLD.completed_at END;

  -- Arrival + session start. Customer arrived -> in_progress stamps both.
  -- Provider arrival_confirmed -> in_progress (legacy) only stamps session start.
  IF v_changing AND NEW.status = 'arrival_confirmed' THEN
    NEW.arrival_confirmed_at := now();
    NEW.arrival_confirmed_by := v_uid;
    NEW.session_started_at := OLD.session_started_at;
  ELSIF v_changing AND NEW.status = 'in_progress' THEN
    IF OLD.status = 'arrived' THEN
      NEW.arrival_confirmed_at := COALESCE(OLD.arrival_confirmed_at, now());
      NEW.arrival_confirmed_by := COALESCE(OLD.arrival_confirmed_by, v_uid);
    ELSE
      NEW.arrival_confirmed_at := OLD.arrival_confirmed_at;
      NEW.arrival_confirmed_by := OLD.arrival_confirmed_by;
    END IF;
    NEW.session_started_at := COALESCE(OLD.session_started_at, now());
  ELSE
    NEW.arrival_confirmed_at := OLD.arrival_confirmed_at;
    NEW.arrival_confirmed_by := OLD.arrival_confirmed_by;
    NEW.session_started_at := OLD.session_started_at;
  END IF;

  NEW.session_ended_at := CASE
    WHEN v_changing AND NEW.status = 'completion_requested' THEN COALESCE(OLD.session_ended_at, now())
    ELSE OLD.session_ended_at
  END;

  IF v_changing AND NEW.status = 'cancelled' THEN
    NEW.cancelled_at := now(); NEW.cancelled_by := v_uid;
  ELSE
    NEW.cancelled_at := OLD.cancelled_at; NEW.cancelled_by := OLD.cancelled_by; NEW.cancellation_reason := OLD.cancellation_reason;
  END IF;

  IF v_changing AND NEW.status = 'no_show' THEN
    NEW.no_show_reported_by := v_uid;
  ELSE
    NEW.no_show_party := OLD.no_show_party; NEW.no_show_reported_by := OLD.no_show_reported_by; NEW.no_show_reason := OLD.no_show_reason;
  END IF;

  IF v_changing AND NEW.status = 'disputed' THEN
    NEW.disputed_at := now();
  ELSE
    NEW.disputed_at := OLD.disputed_at; NEW.dispute_reason := OLD.dispute_reason;
  END IF;

  IF v_changing AND v_is_admin AND OLD.status = 'disputed' AND NEW.status IN ('completed', 'cancelled') THEN
    NEW.dispute_resolved_at := now(); NEW.dispute_resolved_by := v_uid;
  ELSE
    NEW.dispute_resolved_at := OLD.dispute_resolved_at; NEW.dispute_resolved_by := OLD.dispute_resolved_by;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.tg_validate_booking_transition() FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 2b) booking_locations: allow the same cascade, keep every snapshot field
-- ===========================================================================
-- SECURITY DEFINER so the "address is gone" check sees every address row
-- (addresses RLS is owner-only). Direct edits stay refused, except during
-- account anonymization as before.
CREATE OR REPLACE FUNCTION public.tg_block_booking_location_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('famy.account_anonymize', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.address_id IS NOT NULL
     AND NEW.address_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.addresses a WHERE a.id = OLD.address_id)
     AND (to_jsonb(NEW) - 'address_id') = (to_jsonb(OLD) - 'address_id')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'booking_locations rows are immutable' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.tg_block_booking_location_mutation() FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 2d) family member delete cascade (account anonymization)
-- ===========================================================================
-- anonymize_account deletes the customer's family_members. The ON DELETE SET
-- NULL on bookings.family_member_id fires trg_closed_beta_booking_gate
-- (UPDATE OF family_member_id), which refused it for babysitting bookings
-- ("Babysitting requires an owned child family member"), so account deletion
-- failed for every customer with a babysitting booking. Allow only that
-- cascade, and only during account anonymization (famy.account_anonymize):
-- family_member_id from a value to NULL with service_id unchanged.
-- Latest definition: 20260929095936_closed_beta_babysitting_tutoring.sql.
CREATE OR REPLACE FUNCTION public.tg_closed_beta_booking_gate()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.family_member_id IS NOT NULL
     AND NEW.family_member_id IS NULL
     AND NEW.service_id IS NOT DISTINCT FROM OLD.service_id
     AND COALESCE(current_setting('famy.account_anonymize', true), '') = 'on'
  THEN
    RETURN NEW;
  END IF;
  PERFORM public.assert_closed_beta_service_bookable(NEW.service_id);
  PERFORM public.assert_babysitting_requires_owned_child(NEW.service_id, NEW.family_member_id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_closed_beta_booking_gate() FROM PUBLIC, anon, authenticated;

-- booking_family_member_snapshots keeps its own guard unchanged
-- (20261021160000): it already allows updates during anonymization.

-- Customers archive family members (is_active = false); they never hard-delete
-- them. The repository grants only SELECT, INSERT, UPDATE to authenticated,
-- but Production drifted to also grant DELETE. Bring it back in line, so a
-- customer cannot delete a child or elder that a booking still uses.
REVOKE DELETE ON public.family_members FROM anon, authenticated;

-- ===========================================================================
-- 2e) marketplace eligibility: skip the address-delete cascade
-- ===========================================================================
-- tg_enforce_marketplace_booking_eligibility (BEFORE INSERT OR UPDATE OF
-- provider_id, service_id, address_id) re-checked provider eligibility on the
-- ON DELETE SET NULL of bookings.address_id, so deleting an address from a
-- completed booking failed once the provider was on vacation, suspended or no
-- longer eligible. Return early for exactly that cascade: UPDATE, address_id
-- from a value to NULL, the address row gone, provider_id and service_id
-- unchanged. Every other rule is kept.
-- Latest definition: 20261123170000_online_sessions_phase1.sql.
CREATE OR REPLACE FUNCTION public.tg_enforce_marketplace_booking_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.address_id IS NOT NULL
     AND NEW.address_id IS NULL
     AND NEW.provider_id IS NOT DISTINCT FROM OLD.provider_id
     AND NEW.service_id IS NOT DISTINCT FROM OLD.service_id
     AND NOT EXISTS (SELECT 1 FROM public.addresses a WHERE a.id = OLD.address_id)
  THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL
     OR NOT public.has_role(auth.uid(), 'customer')
     OR public.has_role(auth.uid(), 'provider') THEN
    RAISE EXCEPTION 'Customer identity required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.marketplace_eligibility_internal(
      NEW.provider_id, NEW.service_id, NEW.address_id, NEW.service_mode
    ) e
    WHERE e.is_eligible
  ) THEN
    RAISE EXCEPTION
      'Provider is not marketplace eligible for this service mode and address'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_enforce_marketplace_booking_eligibility() FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 2c) addresses: a customer cannot delete an address an open booking uses
-- ===========================================================================
-- Product Owner decision (round 9): an address can be deleted only once every
-- booking on it is terminal (completed or cancelled). Every other status
-- (pending, confirmed, on_the_way, arrived, arrival_confirmed, in_progress,
-- completion_requested, no_show, disputed, and any status added later) counts
-- as open. Clients map the stable code ADDRESS_IN_USE_BY_OPEN_BOOKING.
-- Not applied to system callers (auth.uid() IS NULL: service role, cron,
-- auth.users cascade), to account anonymization (famy.account_anonymize), or
-- to admins doing cleanup.
CREATE OR REPLACE FUNCTION public.tg_guard_address_delete_open_booking()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL
     OR COALESCE(current_setting('famy.account_anonymize', true), '') = 'on'
     OR public.has_role(v_uid, 'admin')
  THEN
    RETURN OLD;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.address_id = OLD.id
      AND b.status NOT IN ('completed', 'cancelled')
  ) THEN
    RAISE EXCEPTION 'ADDRESS_IN_USE_BY_OPEN_BOOKING: This address is used by a booking that has not finished yet.'
      USING ERRCODE = '23503';
  END IF;

  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_guard_address_delete_open_booking() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_address_delete_open_booking ON public.addresses;
CREATE TRIGGER trg_guard_address_delete_open_booking
  BEFORE DELETE ON public.addresses
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_guard_address_delete_open_booking();

NOTIFY pgrst, 'reload schema';
