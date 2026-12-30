-- Online lessons: close customer/provider cancel and reschedule once the lesson
-- starts or both participants have joined (#1086). Admin cancel stays available.
-- Closing a cancelled online lesson also asks the website to delete the LiveKit room.
--
-- Rollback notes:
--   * Restore cancel_booking from 20261216200000_inhome_wallet_cancel_refund.sql.
--   * Restore request_reschedule and respond_reschedule from 20261218000000_reschedule_slot_guard.sql.
--   * Restore admin_set_booking_status from 20261210190000_admin_notify_counts_status.sql.
--   * DROP FUNCTION online_lesson_modification_closed_for_party, assert_online_lesson_modification_allowed,
--     online_lesson_modification_closed, online_session_participant_present_in_lesson_window,
--     claim_online_session_room_close_ticket, famy_invoke_online_session_room_close;
--   * DROP TABLE online_session_room_close_tickets;
--   * DELETE FROM public.settings WHERE key = 'online_session_room_close';

CREATE OR REPLACE FUNCTION public.online_session_participant_present_in_lesson_window(
  p_booking_id uuid,
  p_participant text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.session_events se
    JOIN public.bookings b ON b.id = se.booking_id
    WHERE se.booking_id = p_booking_id
      AND se.participant = p_participant
      AND se.joined_at >= b.start_at - interval '10 minutes'
      AND (
        se.left_at IS NULL
        OR se.left_at > se.joined_at + interval '1 second'
      )
  );
$$;

REVOKE ALL ON FUNCTION public.online_session_participant_present_in_lesson_window(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.online_session_participant_present_in_lesson_window(uuid, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.online_lesson_modification_closed(p_booking_id uuid)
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
  IF COALESCE(v_booking.service_mode, 'in_person') <> 'online' THEN
    RETURN false;
  END IF;
  IF v_booking.status::text <> 'confirmed' THEN
    RETURN false;
  END IF;
  IF v_now >= v_booking.start_at THEN
    RETURN true;
  END IF;
  RETURN public.online_session_participant_present_in_lesson_window(p_booking_id, 'customer')
    AND public.online_session_participant_present_in_lesson_window(p_booking_id, 'provider');
END;
$$;

REVOKE ALL ON FUNCTION public.online_lesson_modification_closed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.online_lesson_modification_closed(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.assert_online_lesson_modification_allowed(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.online_lesson_modification_closed(p_booking_id) THEN
    RAISE EXCEPTION
      'ONLINE_LESSON_MODIFICATION_CLOSED: The online lesson has started or both participants have joined; cancellation and rescheduling are no longer available.'
      USING ERRCODE = '23514';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_online_lesson_modification_allowed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_online_lesson_modification_allowed(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.online_lesson_modification_closed_for_party(p_booking_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_customer_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT b.customer_id INTO v_customer_id FROM public.bookings b WHERE b.id = p_booking_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;

  IF v_customer_id <> v_uid
     AND NOT EXISTS (
       SELECT 1 FROM public.providers p
       JOIN public.bookings b ON b.provider_id = p.id
       WHERE b.id = p_booking_id AND p.profile_id = v_uid
     )
     AND NOT public.has_role(v_uid, 'admin')
  THEN
    RAISE EXCEPTION 'You are not authorized to view this booking.' USING ERRCODE = '42501';
  END IF;

  RETURN public.online_lesson_modification_closed(p_booking_id);
END;
$$;

REVOKE ALL ON FUNCTION public.online_lesson_modification_closed_for_party(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.online_lesson_modification_closed_for_party(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- LiveKit room close (pg_net -> website), after online cancel_booking succeeds
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.online_session_room_close_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);

ALTER TABLE public.online_session_room_close_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.online_session_room_close_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.online_session_room_close_tickets TO service_role;

CREATE INDEX IF NOT EXISTS idx_online_session_room_close_tickets_booking_id
  ON public.online_session_room_close_tickets (booking_id);

INSERT INTO public.settings (key, value, updated_at)
VALUES (
  'online_session_room_close',
  jsonb_build_object('url', 'https://famyeg.com/api/online-sessions/close-room'),
  now()
)
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.claim_online_session_room_close_ticket(p_ticket uuid, p_booking_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_ticket IS NULL OR p_booking_id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.online_session_room_close_tickets
  SET used_at = now()
  WHERE id = p_ticket
    AND booking_id = p_booking_id
    AND used_at IS NULL
    AND created_at >= now() - interval '2 minutes';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_online_session_room_close_ticket(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_online_session_room_close_ticket(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.famy_invoke_online_session_room_close(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_ticket uuid;
BEGIN
  BEGIN
    DELETE FROM public.online_session_room_close_tickets
    WHERE created_at < now() - interval '1 day';

    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
      RAISE NOTICE 'famy_invoke_online_session_room_close skipped: pg_net unavailable';
      RETURN;
    END IF;

    SELECT NULLIF(btrim(s.value->>'url'), '') INTO v_url
    FROM public.settings s
    WHERE s.key = 'online_session_room_close';

    IF v_url IS NULL OR v_url !~ '^https://[^/?#]+/api/online-sessions/close-room$' THEN
      RAISE NOTICE 'famy_invoke_online_session_room_close skipped: settings.online_session_room_close.url missing or invalid';
      RETURN;
    END IF;

    INSERT INTO public.online_session_room_close_tickets (booking_id)
    VALUES (p_booking_id)
    RETURNING id INTO v_ticket;

    PERFORM net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('ticket', v_ticket, 'booking_id', p_booking_id),
      timeout_milliseconds := 15000
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'famy_invoke_online_session_room_close failed for booking %: %', p_booking_id, SQLERRM;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.famy_invoke_online_session_room_close(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_invoke_online_session_room_close(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- cancel_booking (from 20261216200000_inhome_wallet_cancel_refund.sql)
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
    v_online
    -- In-home: only a free cancellation (no fee) goes back to the wallet
    -- automatically. A late in-home cancel stays on the admin refund path.
    OR v_fee = 0
  ) THEN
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
-- request_reschedule / respond_reschedule (from 20261218000000_reschedule_slot_guard.sql)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_reschedule(
  p_booking_id uuid, p_proposed_start timestamptz, p_proposed_end timestamptz, p_reason text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_booking RECORD;
  v_id uuid;
  v_duration interval;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR v_booking.customer_id <> auth.uid() THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;
  IF v_booking.status NOT IN ('pending', 'confirmed') THEN
    RAISE EXCEPTION 'This booking can no longer be rescheduled.' USING ERRCODE = '23514';
  END IF;
  IF COALESCE(v_booking.service_mode, 'in_person') = 'online' AND v_booking.status::text = 'confirmed' THEN
    PERFORM public.assert_online_lesson_modification_allowed(p_booking_id);
  END IF;
  IF p_proposed_end <= p_proposed_start THEN
    RAISE EXCEPTION 'Invalid proposed time range.' USING ERRCODE = '23514';
  END IF;

  v_duration := v_booking.end_at - v_booking.start_at;
  IF p_proposed_end - p_proposed_start IS DISTINCT FROM v_duration THEN
    RAISE EXCEPTION 'Reschedule must keep the same session length.' USING ERRCODE = '23514';
  END IF;
  PERFORM public.assert_reschedule_slot(v_booking.id, p_proposed_start, p_proposed_end);

  INSERT INTO public.booking_reschedule_requests (
    booking_id, original_start_at, original_end_at, proposed_start_at, proposed_end_at, requested_by, request_reason
  ) VALUES (
    p_booking_id, v_booking.start_at, v_booking.end_at, p_proposed_start, p_proposed_end, auth.uid(), p_reason
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_reschedule(
  p_request_id uuid, p_action text, p_reason text DEFAULT NULL,
  p_counter_start timestamptz DEFAULT NULL, p_counter_end timestamptz DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_req RECORD;
  v_booking RECORD;
  v_is_provider boolean;
  v_expected_responder_is_provider boolean;
  v_new_id uuid;
  v_duration interval;
BEGIN
  IF p_action NOT IN ('accept', 'reject', 'counter') THEN
    RAISE EXCEPTION 'Invalid action.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_req FROM public.booking_reschedule_requests WHERE id = p_request_id;
  IF NOT FOUND OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This reschedule request is no longer open.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_req.booking_id FOR UPDATE;
  v_is_provider := EXISTS (SELECT 1 FROM public.providers p WHERE p.id = v_booking.provider_id AND p.profile_id = auth.uid());
  v_expected_responder_is_provider := (v_req.requested_by = v_booking.customer_id);

  IF v_expected_responder_is_provider AND NOT v_is_provider THEN
    RAISE EXCEPTION 'Only the provider can respond to this request.' USING ERRCODE = '42501';
  END IF;
  IF NOT v_expected_responder_is_provider AND v_booking.customer_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the customer can respond to this request.' USING ERRCODE = '42501';
  END IF;
  IF p_action = 'counter' AND NOT v_expected_responder_is_provider THEN
    RAISE EXCEPTION 'Only the provider may propose a different time.' USING ERRCODE = '42501';
  END IF;

  v_duration := v_booking.end_at - v_booking.start_at;

  IF p_action = 'accept' THEN
    IF v_booking.status NOT IN ('pending', 'confirmed') THEN
      RAISE EXCEPTION 'This booking can no longer be rescheduled.' USING ERRCODE = '23514';
    END IF;
    IF COALESCE(v_booking.service_mode, 'in_person') = 'online' AND v_booking.status::text = 'confirmed' THEN
      PERFORM public.assert_online_lesson_modification_allowed(v_booking.id);
    END IF;
    IF v_req.proposed_end_at - v_req.proposed_start_at IS DISTINCT FROM v_duration THEN
      RAISE EXCEPTION 'Reschedule must keep the same session length.' USING ERRCODE = '23514';
    END IF;
    PERFORM public.assert_reschedule_slot(v_booking.id, v_req.proposed_start_at, v_req.proposed_end_at); -- check_booking_slot_reschedule_service_id (keeps the elder care re-apply idempotent)

    PERFORM set_config('app.reschedule_in_progress', 'on', true);
    UPDATE public.bookings SET start_at = v_req.proposed_start_at, end_at = v_req.proposed_end_at WHERE id = v_booking.id;

    UPDATE public.booking_reschedule_requests
      SET status = 'accepted', responded_by = auth.uid(), response_reason = p_reason, responded_at = now()
      WHERE id = p_request_id;

  ELSIF p_action = 'reject' THEN
    IF p_reason IS NULL OR btrim(p_reason) = '' THEN
      RAISE EXCEPTION 'A reason is required to decline a reschedule request.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.booking_reschedule_requests
      SET status = 'rejected', responded_by = auth.uid(), response_reason = p_reason, responded_at = now()
      WHERE id = p_request_id;

  ELSE
    IF p_counter_start IS NULL OR p_counter_end IS NULL OR p_counter_end <= p_counter_start THEN
      RAISE EXCEPTION 'A valid counter-proposed time range is required.' USING ERRCODE = '23514';
    END IF;
    IF p_counter_end - p_counter_start IS DISTINCT FROM v_duration THEN
      RAISE EXCEPTION 'Reschedule must keep the same session length.' USING ERRCODE = '23514';
    END IF;
    IF v_booking.status NOT IN ('pending', 'confirmed') THEN
      RAISE EXCEPTION 'This booking can no longer be rescheduled.' USING ERRCODE = '23514';
    END IF;
    IF COALESCE(v_booking.service_mode, 'in_person') = 'online' AND v_booking.status::text = 'confirmed' THEN
      PERFORM public.assert_online_lesson_modification_allowed(v_booking.id);
    END IF;
    PERFORM public.assert_reschedule_slot(v_booking.id, p_counter_start, p_counter_end);

    UPDATE public.booking_reschedule_requests
      SET status = 'counter_proposed', responded_by = auth.uid(), response_reason = p_reason, responded_at = now()
      WHERE id = p_request_id;

    INSERT INTO public.booking_reschedule_requests (
      booking_id, responds_to_id, original_start_at, original_end_at, proposed_start_at, proposed_end_at, requested_by, request_reason
    ) VALUES (
      v_booking.id, p_request_id, v_booking.start_at, v_booking.end_at, p_counter_start, p_counter_end, auth.uid(), p_reason
    ) RETURNING id INTO v_new_id;
  END IF;

  RETURN COALESCE(v_new_id, p_request_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.request_reschedule(uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_reschedule(uuid, timestamptz, timestamptz, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.respond_reschedule(uuid, text, text, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_reschedule(uuid, text, text, timestamptz, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- admin_set_booking_status: close the LiveKit room on online cancel (#1086)
-- Re-derived from 20261210190000_admin_notify_counts_status.sql
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_booking_status(p_booking_id uuid, p_status booking_status, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_booking public.bookings;
  v_reason RECORD;
  v_allowed_targets CONSTANT public.booking_status[] := ARRAY[
    'confirmed', 'on_the_way', 'arrived', 'arrival_confirmed',
    'in_progress', 'completion_requested', 'completed', 'cancelled'
  ]::public.booking_status[];
  v_lifecycle CONSTANT public.booking_status[] := ARRAY[
    'pending', 'confirmed', 'on_the_way', 'arrived', 'arrival_confirmed',
    'in_progress', 'completion_requested', 'completed'
  ]::public.booking_status[];
BEGIN
  IF v_uid IS NULL OR public.has_role(v_uid, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_booking_id IS NULL THEN
    RAISE EXCEPTION 'Booking is required.' USING ERRCODE = '23514';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required.' USING ERRCODE = '23514';
  END IF;
  IF p_status IS NULL OR NOT (p_status = ANY (v_allowed_targets)) THEN
    RAISE EXCEPTION 'Invalid booking status.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;
  IF v_booking.status IN ('disputed', 'no_show', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'This booking can no longer be changed.' USING ERRCODE = '23514';
  END IF;

  IF p_status IS DISTINCT FROM 'cancelled' THEN
    IF array_position(v_lifecycle, p_status) IS NULL
       OR array_position(v_lifecycle, v_booking.status) IS NULL
       OR array_position(v_lifecycle, p_status) < array_position(v_lifecycle, v_booking.status)
    THEN
      RAISE EXCEPTION 'Booking status can only move forward or stay the same.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  PERFORM set_config('app.admin_override_in_progress', 'on', true);
  PERFORM set_config('app.audit_reason', btrim(p_reason), true);
  IF p_status = 'cancelled' AND v_booking.status IN ('pending', 'confirmed') THEN
    PERFORM set_config('app.cancellation_in_progress', 'on', true);
  END IF;

  UPDATE public.bookings
  SET status = p_status
  WHERE id = p_booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;

  -- 'completed': trg_booking_ledger_on_complete applies the ledger shares.
  -- 'cancelled': the same admin path as cancel_booking(): record the
  -- cancellation (admin, no fee) and, when Famy holds no money yet, return
  -- the wallet amount reserved at checkout. Held money stays held and shows
  -- as a refund due in the payments queue, as after the «إلغاء» button.
  IF p_status = 'cancelled' THEN
    SELECT * INTO v_reason FROM public.cancellation_reasons WHERE code = 'admin_other' LIMIT 1;
    INSERT INTO public.booking_cancellations (
      booking_id, previous_status, cancelled_by_user_id, cancelled_by_role,
      reason_id, reason_code, reason_name_en, reason_name_ar, note, cancellation_fee
    ) VALUES (
      p_booking_id, v_booking.status, v_uid, 'admin',
      v_reason.id, 'admin_other',
      COALESCE(v_reason.name_en, 'Other (support intervention)'),
      COALESCE(v_reason.name_ar, 'سبب آخر (الدعم)'),
      btrim(p_reason), 0
    )
    ON CONFLICT (booking_id) DO NOTHING;

    IF NOT public.booking_money_held(p_booking_id) THEN
      PERFORM public.restore_customer_wallet_checkout_debit(p_booking_id);
    END IF;

    IF COALESCE(v_booking.service_mode, 'in_person') = 'online' THEN
      PERFORM public.famy_invoke_online_session_room_close(p_booking_id);
    END IF;
  END IF;
END;
$function$;