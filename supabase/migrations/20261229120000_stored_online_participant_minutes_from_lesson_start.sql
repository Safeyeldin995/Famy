-- Stored bookings.online_participant_minutes: count attendance from lesson start (#1047).
-- Outcome and absence settlement logic are unchanged (re-derived from
-- 20261126190000_online_presence_poller.sql).

DO $$
DECLARE
  v_md5 text;
  v_expected_old constant text := 'fad9c58fed396ca9dc1001bf0e4d9c24';
  v_expected_new constant text := '28c7b5f2e6782f3bb87be8ef760e42b7';
BEGIN
  SELECT md5(prosrc) INTO v_md5
  FROM pg_proc
  WHERE oid = 'public.resolve_online_session_bookings()'::regprocedure;

  IF v_md5 IS DISTINCT FROM v_expected_old AND v_md5 IS DISTINCT FROM v_expected_new THEN
    RAISE EXCEPTION
      'resolve_online_session_bookings body MD5 % does not match expected old (%) or new (%)',
      v_md5, v_expected_old, v_expected_new;
  END IF;

  IF v_md5 = v_expected_new THEN
    RETURN;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.resolve_online_session_bookings()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking RECORD;
  v_settings record;
  v_overlap numeric;
  v_required numeric;
  v_duration_min numeric;
  v_outcome text;
  v_event_count integer;
  v_customer_present boolean;
  v_provider_present boolean;
  v_participant_minutes integer;
  v_evidence_ok boolean;
  v_count integer := 0;
BEGIN
  SELECT * INTO v_settings FROM public.online_session_settings() LIMIT 1;

  FOR v_booking IN
    SELECT b.*
    FROM public.bookings b
    WHERE b.service_mode = 'online'
      AND b.status IN ('confirmed', 'completed')
      AND b.end_at + (COALESCE(v_settings.grace_minutes_after_end, 15) * interval '1 minute') <= now()
      AND b.online_session_outcome IS NULL
    ORDER BY b.end_at, b.id
    FOR UPDATE OF b SKIP LOCKED
  LOOP
    SELECT count(*)::integer INTO v_event_count
    FROM public.session_events se
    WHERE se.booking_id = v_booking.id;

    v_evidence_ok := public.online_session_presence_evidence_ok(v_booking.id);

    v_duration_min := GREATEST(
      EXTRACT(epoch FROM (v_booking.end_at - v_booking.start_at)) / 60.0,
      0
    );
    v_required := v_duration_min * COALESCE(v_settings.overlap_ratio, 0.5);
    v_overlap := public.online_session_overlap_minutes(v_booking.id);
    v_customer_present := public.online_session_participant_present(v_booking.id, 'customer');
    v_provider_present := public.online_session_participant_present(v_booking.id, 'provider');

    IF v_event_count = 0 AND NOT v_evidence_ok THEN
      v_outcome := 'admin_review_no_events';
    ELSIF NOT v_customer_present AND NOT v_provider_present THEN
      v_outcome := 'both_absent';
    ELSIF NOT v_provider_present THEN
      v_outcome := 'provider_absent';
    ELSIF NOT v_customer_present THEN
      v_outcome := 'customer_absent';
    ELSIF v_overlap < v_required THEN
      v_outcome := 'admin_review_overlap';
    ELSE
      v_outcome := 'complete';
    END IF;

    -- An absence is money-relevant (refund / fee). Without trustworthy
    -- attendance data (no webhook events and poor poll coverage), never
    -- settle it automatically: send it to admin review instead.
    IF v_outcome IN ('provider_absent', 'customer_absent', 'both_absent')
       AND NOT v_evidence_ok THEN
      v_outcome := 'admin_review_no_events';
    END IF;

    SELECT COALESCE(
      sum(
        GREATEST(
          EXTRACT(
            epoch FROM (
              COALESCE(se.left_at, LEAST(now(), v_booking.end_at))
                - GREATEST(se.joined_at, v_booking.start_at)
            )
          ),
          0
        )
      )::integer / 60,
      0
    ) INTO v_participant_minutes
    FROM public.session_events se
    WHERE se.booking_id = v_booking.id;

    UPDATE public.bookings
    SET online_session_outcome = v_outcome,
        online_participant_minutes = v_participant_minutes
    WHERE id = v_booking.id AND online_session_outcome IS NULL;

    -- #517: an absence is settled (refund / fee) while the lesson is still
    -- confirmed; a lesson the tutor already completed is only reviewed.
    IF v_outcome IN ('provider_absent', 'customer_absent', 'both_absent')
       AND v_booking.status = 'confirmed' THEN
      PERFORM public.settle_online_session_absence(v_booking.id, v_outcome);
      v_count := v_count + 1;
    END IF;

    IF v_outcome IN (
      'admin_review_no_events', 'admin_review_overlap',
      'provider_absent', 'customer_absent', 'both_absent'
    ) THEN
      PERFORM public.open_online_session_admin_review(
        v_booking.id,
        'Online session evidence: ' || v_outcome,
        jsonb_build_object(
          'overlap_minutes', v_overlap,
          'required_overlap_minutes', v_required,
          'event_count', v_event_count,
          'evidence_ok', v_evidence_ok,
          'outcome', v_outcome,
          'booking_status_before', v_booking.status
        )
      );
    END IF;

    -- History is protected by the online_session_outcome IS NULL filter above:
    -- lessons already resolved are never revisited.
    IF v_outcome = 'complete'
       AND v_booking.status = 'confirmed' THEN
      PERFORM set_config('app.auto_complete_in_progress', 'on', true);
      PERFORM set_config('app.audit_reason', 'online_session_auto_complete', true);

      UPDATE public.bookings
      SET status = 'completed',
          session_started_at = COALESCE(session_started_at, v_booking.start_at),
          session_ended_at = COALESCE(session_ended_at, v_booking.end_at),
          completion_requested_at = COALESCE(completion_requested_at, v_booking.end_at),
          completed_at = COALESCE(completed_at, now()),
          status_changed_at = now(),
          status_changed_by = NULL
      WHERE id = v_booking.id
        AND status = 'confirmed';

      IF FOUND THEN
        v_count := v_count + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_online_session_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_online_session_bookings() TO service_role;