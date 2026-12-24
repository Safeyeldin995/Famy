-- An account cannot be deleted while a case about the person is under review.
-- Same guard as active bookings and unpaid balances: account_deletion_check
-- gives the reason, anonymize_account refuses.
--
-- A case is open while its status is one of:
--   provider_incidents           open, investigating      -> the provider
--   ugc_reports                  open                     -> author of the message or review,
--                                                            or the other side of the chat
--     A review counts when its own provider reported it. After an admin dismissed
--     a report, a new one from the same reporter on the same subject does not
--     count. Every report still reaches the admin queue.
--   disputes                     open, info_requested     -> both booking parties
--   online_lesson_issue_reports  open, category behavior  -> the other side of the lesson
-- Everything else (support tickets, no-show reports, lesson absence or
-- connection reports, closed cases) does not count. While the booking itself is
-- still active or disputed, the reason stays active_bookings, as before.
--
-- Closing the case in the admin pages lifts the guard at once:
--   /admin/reports-ugc (content reports and provider incidents), /admin/cases
--   (disputes), /admin/online-lesson-issues.
--
-- No stored row is changed. Safe to run again.

-- ---------------------------------------------------------------------------
-- 1. Is a case about this person open?
--    An account that is already deleted has none, so a retry of its clean-up
--    can always finish.
CREATE OR REPLACE FUNCTION public.account_deletion_has_open_case(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles pr WHERE pr.id = p_user_id AND pr.deleted_at IS NULL
  )
  AND (
    EXISTS (
      SELECT 1
      FROM public.provider_incidents i
      JOIN public.providers pv ON pv.id = i.provider_id
      WHERE pv.profile_id = p_user_id
        AND i.status IN ('open', 'investigating')
    )
    OR EXISTS (
      SELECT 1
      FROM public.ugc_reports r
      LEFT JOIN public.messages m ON m.id = r.message_id
      LEFT JOIN public.conversations c ON c.id = r.conversation_id
      LEFT JOIN public.reviews rv ON rv.id = r.review_id
      LEFT JOIN public.providers rp ON rp.id = rv.provider_id
      WHERE r.status = 'open'
        AND r.reported_by <> p_user_id
        AND CASE r.subject_type
              WHEN 'chat_message' THEN m.sender_id = p_user_id
              WHEN 'chat_thread' THEN p_user_id IN (c.customer_id, c.provider_user_id)
              WHEN 'review' THEN rv.customer_id = p_user_id
                AND r.reporter_role = 'provider'
                AND rp.profile_id = r.reported_by
            END
        AND NOT EXISTS (
          SELECT 1
          FROM public.ugc_reports earlier
          WHERE earlier.reported_by = r.reported_by
            AND earlier.subject_type = r.subject_type
            AND earlier.status = 'dismissed'
            AND CASE r.subject_type
                  WHEN 'chat_message' THEN earlier.message_id = r.message_id
                  WHEN 'chat_thread' THEN earlier.conversation_id = r.conversation_id
                  WHEN 'review' THEN earlier.review_id = r.review_id
                END
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.disputes d
      JOIN public.bookings b ON b.id = d.booking_id
      JOIN public.providers pv ON pv.id = b.provider_id
      WHERE d.status IN ('open', 'info_requested')
        AND p_user_id IN (b.customer_id, pv.profile_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.online_lesson_issue_reports l
      JOIN public.bookings b ON b.id = l.booking_id
      JOIN public.providers pv ON pv.id = b.provider_id
      WHERE l.status = 'open'
        AND l.category = 'behavior'
        AND l.reported_by <> p_user_id
        AND p_user_id IN (b.customer_id, pv.profile_id)
    )
  );
$$;

REVOKE ALL ON FUNCTION public.account_deletion_has_open_case(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.account_deletion_has_open_case(uuid) IS
  'True while a case about this person is under review. Used by account_deletion_check and anonymize_account.';

-- ---------------------------------------------------------------------------
-- 2. Use it in the check and in the deletion itself. Patched on the live body:
--    owner, grants, SECURITY DEFINER and search_path stay. A function that
--    already has the guard is skipped; a missing anchor stops the migration.
DO $do$
DECLARE
  v_patch record;
  v_def text;
BEGIN
  FOR v_patch IN
    SELECT * FROM (VALUES
      ('public.account_deletion_check()',
$t$    RETURN jsonb_build_object('ok', false, 'reason', 'active_bookings');
  END IF;
$t$,
$t$    RETURN jsonb_build_object('ok', false, 'reason', 'active_bookings');
  END IF;

  IF public.account_deletion_has_open_case(v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'under_review');
  END IF;
$t$),
      ('public.anonymize_account(uuid,boolean)',
$t$  IF public.account_deletion_has_active_bookings(p_user_id) THEN
$t$,
$t$  IF public.account_deletion_has_open_case(p_user_id) THEN
    RAISE EXCEPTION 'account_deletion_blocked' USING ERRCODE = '42501';
  END IF;

  IF public.account_deletion_has_active_bookings(p_user_id) THEN
$t$)
    ) AS p(fn, expected, replacement)
  LOOP
    v_def := pg_get_functiondef(v_patch.fn::regprocedure);
    CONTINUE WHEN position('account_deletion_has_open_case' IN v_def) > 0;

    IF (length(v_def) - length(replace(v_def, v_patch.expected, ''))) / length(v_patch.expected) <> 1 THEN
      RAISE EXCEPTION 'account deletion open case: expected text not found exactly once in %', v_patch.fn;
    END IF;
    EXECUTE replace(v_def, v_patch.expected, v_patch.replacement);
  END LOOP;
END
$do$;

-- ---------------------------------------------------------------------------
-- 3. Provider incidents: read and closed by admins only.
DROP POLICY IF EXISTS "incidents visible to admin and provider" ON public.provider_incidents;
DROP POLICY IF EXISTS "admins read incidents" ON public.provider_incidents;
CREATE POLICY "admins read incidents" ON public.provider_incidents
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role));

CREATE OR REPLACE FUNCTION public.admin_close_provider_incident(
  p_incident_id uuid,
  p_status text,
  p_admin_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_incident public.provider_incidents%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid incident status.' USING ERRCODE = '23514';
  END IF;
  IF p_admin_notes IS NULL OR btrim(p_admin_notes) = '' THEN
    RAISE EXCEPTION 'Admin notes are required.' USING ERRCODE = '23514';
  END IF;
  IF length(btrim(p_admin_notes)) > 2000 THEN
    RAISE EXCEPTION 'Admin notes can have at most 2000 characters.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_incident FROM public.provider_incidents WHERE id = p_incident_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Incident not found.' USING ERRCODE = '42501';
  END IF;
  IF v_incident.status NOT IN ('open', 'investigating') THEN
    RAISE EXCEPTION 'Incident is already closed.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.providers pv
    WHERE pv.id = v_incident.provider_id AND pv.profile_id = v_uid
  ) THEN
    RAISE EXCEPTION 'INCIDENT_SELF_REVIEW: You cannot close a case about your own account.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.provider_incidents SET
    status = p_status::public.incident_status,
    resolution = btrim(p_admin_notes),
    resolved_by = v_uid,
    resolved_at = now()
  WHERE id = p_incident_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity, entity_id, booking_id, reason, diff
  ) VALUES (
    v_uid, 'admin', 'close_incident', 'provider_incidents', p_incident_id,
    v_incident.booking_id, btrim(p_admin_notes), jsonb_build_object('status', p_status)
  );

  RETURN p_incident_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_close_provider_incident(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_close_provider_incident(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
