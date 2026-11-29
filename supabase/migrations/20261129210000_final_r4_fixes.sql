-- Final audit round 4 fixes (#652, #654, #655) and a profiles hardening.
--
-- Every function below is re-derived from its latest definition on main:
--   provider_upsert_teaching_capability
--     20261128130000_quran_music_categories.sql, category list extended in place
--     by 20261129170000_languages_category_music_in_person.sql
--   provider_save_teaching_group, revoke_parent_link
--     20261129200000_final_r3_fixes.sql
--   register_parent_guardian_contact
--     20261129153000_final_r2_fixes.sql
--   create_booking
--     20261128130000_quran_music_categories.sql, category list extended in place
--     by 20261129170000_languages_category_music_in_person.sql
-- Functions changed in place (from pg_get_functiondef) assert that each anchor is
-- found exactly once, so a rewrite is never skipped or doubled. Changes are marked
-- with the issue number.

-- ===========================================================================
-- #652: the single-level teaching RPC follows the same rules as the group save
-- ===========================================================================
-- provider_upsert_teaching_capability is callable by any signed-in provider (the
-- web editor uses it). It had no «بتدرس لمين؟» check and took grades for a
-- switched-off section (school tutoring today).
--
-- Shape:
--   _provider_upsert_teaching_capability_row  the live upsert body, renamed, plus
--     the section/service check (#652). Internal: provider_save_teaching_group
--     calls it, nobody else can.
--   provider_upsert_teaching_capability       the public RPC: refuses a language
--     whose audience was never chosen, then calls the row function.
-- provider_save_teaching_group sets the audience after saving the levels, so it
-- calls the row function directly and keeps its own TEACHING_AUDIENCE_REQUIRED
-- check (unchanged from #632).
DO $do$
DECLARE
  v_def text;
  v_new text;
  v_old_name constant text := 'FUNCTION public.provider_upsert_teaching_capability(';
  v_new_name constant text := 'FUNCTION public._provider_upsert_teaching_capability_row(';
  v_anchor constant text := E'RAISE EXCEPTION ''TEACHING_SUBJECT_NOT_LINKED: Service is not a tutoring service.'' USING ERRCODE = ''23514'';\n  END IF;\n';
  v_check constant text := E'RAISE EXCEPTION ''TEACHING_SUBJECT_NOT_LINKED: Service is not a tutoring service.'' USING ERRCODE = ''23514'';\n  END IF;\n'
    || E'  -- #652: a switched-off section or service takes no new grades (same rule as\n'
    || E'  -- provider_save_onboarding_section). Approved grades stay as they are.\n'
    || E'  IF v_service.is_active IS NOT TRUE OR NOT EXISTS (\n'
    || E'    SELECT 1 FROM public.categories c WHERE c.id = v_service.category_id AND c.is_active\n'
    || E'  ) THEN\n'
    || E'    RAISE EXCEPTION ''TEACHING_SERVICE_INACTIVE: This section is not available right now.'' USING ERRCODE = ''23514'';\n'
    || E'  END IF;\n';
BEGIN
  v_def := pg_get_functiondef('public.provider_upsert_teaching_capability(uuid,uuid,uuid,uuid,integer,integer,uuid)'::regprocedure);
  IF (length(v_def) - length(replace(v_def, v_old_name, ''))) / length(v_old_name) <> 1 THEN
    RAISE EXCEPTION 'final r4: upsert name not found exactly once';
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'final r4: upsert category guard not found exactly once';
  END IF;
  v_new := replace(replace(v_def, v_old_name, v_new_name), v_anchor, v_check);
  EXECUTE v_new;
END
$do$;

REVOKE ALL ON FUNCTION public._provider_upsert_teaching_capability_row(uuid, uuid, uuid, uuid, integer, integer, uuid)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.provider_upsert_teaching_capability(
  p_service_id uuid,
  p_subject_id uuid,
  p_curriculum_id uuid,
  p_level_id uuid,
  p_session_duration_min int,
  p_session_price integer,
  p_id uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider_id uuid;
  v_is_language boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'TEACHING_UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_provider_id FROM public.providers WHERE profile_id = v_uid;
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'TEACHING_UNAUTHORIZED: Provider profile required.' USING ERRCODE = '42501';
  END IF;

  -- #652: a language needs «بتدرس لمين؟» first (provider_save_teaching_group or
  -- provider_set_teaching_audience); this RPC has no audience of its own.
  SELECT COALESCE(s.code LIKE 'lang\_%', false) INTO v_is_language
    FROM public.teaching_subjects s WHERE s.id = p_subject_id;
  IF COALESCE(v_is_language, false) AND NOT EXISTS (
    SELECT 1 FROM public.provider_teaching_capabilities c
     WHERE c.provider_id = v_provider_id
       AND c.service_id = p_service_id
       AND c.subject_id = p_subject_id
       AND c.learner_audience_confirmed
  ) THEN
    RAISE EXCEPTION 'TEACHING_AUDIENCE_REQUIRED' USING ERRCODE = '23514';
  END IF;

  RETURN public._provider_upsert_teaching_capability_row(
    p_service_id, p_subject_id, p_curriculum_id, p_level_id,
    p_session_duration_min, p_session_price, p_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.provider_upsert_teaching_capability(uuid, uuid, uuid, uuid, integer, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_upsert_teaching_capability(uuid, uuid, uuid, uuid, integer, integer, uuid) TO authenticated;

-- The group save calls the row function (same arguments, p_id defaults to NULL).
DO $do$
DECLARE
  v_fn regprocedure := 'public.provider_save_teaching_group(uuid,uuid,uuid,uuid[],integer,integer,text)'::regprocedure;
  v_def text;
  v_old constant text := 'PERFORM public.provider_upsert_teaching_capability(';
  v_new constant text := 'PERFORM public._provider_upsert_teaching_capability_row(';
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'final r4: upsert call not found exactly once in %', v_fn;
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;

-- ===========================================================================
-- #654: the parent-link lock starts when the parent acknowledges
-- ===========================================================================
-- A link is 'linked' as soon as the typed phone matches an adult customer, but
-- the student keeps seeing «اتبعت» until that person taps «تمام» (decided_at).
-- Locking before that left a student stuck on a mistyped number and told them
-- the number is on Famy. Now:
--   not acknowledged: the student can change or remove it, like 'notified'; the
--     person behind the number is told it was removed;
--   acknowledged: locked as in #616 / #636 (the parent or an admin removes it).
CREATE OR REPLACE FUNCTION public.register_parent_guardian_contact(
  p_parent_phone text,
  p_parent_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_digits text;
  v_email text;
  v_age integer;
  v_parent_id uuid;
  v_student_name text;
  v_link_id uuid;
  v_flag_token uuid;
  v_status text;
  v_recent integer;
  v_target_recent integer;
  v_prev public.student_parent_links%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF public.is_admin_account(v_uid) OR NOT public.has_role(v_uid, 'customer') THEN
    RAISE EXCEPTION 'admin_account_restricted' USING ERRCODE = 'P0001';
  END IF;
  v_age := public.booking_online_age_years(v_uid, NULL);
  IF v_age IS NULL OR v_age < 12 THEN
    RAISE EXCEPTION 'Parent guardian contact is only for students aged 12 and above.' USING ERRCODE = '23514';
  END IF;
  IF v_age >= 18 THEN
    RAISE EXCEPTION 'Parent guardian contact is not required for adults.' USING ERRCODE = '23514';
  END IF;

  -- #654: lock the student's open links first, so a parent acknowledging at the
  -- same moment is seen by the check below.
  PERFORM 1 FROM public.student_parent_links l
   WHERE l.student_id = v_uid AND l.status IN ('notified', 'linked', 'flagged_not_my_child')
   ORDER BY l.id
   FOR UPDATE;

  -- #616: a linked parent is locked for the student.
  -- #654: only once the parent has acknowledged (decided_at set). Before that the
  -- student still sees «اتبعت» (student_parent_link_status reports 'notified') and
  -- can fix a mistyped number, so the answer never tells whether a phone is on Famy.
  IF EXISTS (
    SELECT 1 FROM public.student_parent_links l
    WHERE l.student_id = v_uid AND l.status = 'linked' AND l.decided_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'parent_link_locked' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::integer INTO v_recent
  FROM public.student_parent_links l
  WHERE l.student_id = v_uid AND l.requested_at > now() - interval '24 hours';
  IF v_recent >= 3 THEN
    RAISE EXCEPTION 'parent_link_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  v_digits := public.famy_profile_phone_digits(p_parent_phone);
  IF v_digits IS NULL OR v_digits !~ '^201[0125][0-9]{8}$' THEN
    RAISE EXCEPTION 'INVALID_PHONE' USING ERRCODE = 'P0001';
  END IF;
  v_email := public.famy_normalize_parent_email(p_parent_email);
  IF NOT public.famy_valid_parent_email(v_email) THEN
    RAISE EXCEPTION 'INVALID_EMAIL' USING ERRCODE = 'P0001';
  END IF;

  -- One phone number can be listed by a few students a day (siblings), not by many.
  SELECT count(*)::integer INTO v_target_recent
  FROM public.student_parent_links l
  WHERE l.requested_parent_phone = v_digits
    AND l.student_id <> v_uid
    AND l.requested_at > now() - interval '24 hours';
  IF v_target_recent >= 5 THEN
    RAISE EXCEPTION 'parent_link_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  v_parent_id := public._student_parent_link_resolve_parent(v_digits, v_uid);
  v_status := CASE WHEN v_parent_id IS NOT NULL THEN 'linked' ELSE 'notified' END;

  SELECT * INTO v_prev
  FROM public.student_parent_links
  WHERE student_id = v_uid AND status IN ('notified', 'linked', 'flagged_not_my_child')
  ORDER BY requested_at DESC
  LIMIT 1
  FOR UPDATE;

  UPDATE public.student_parent_links
  SET status = 'revoked', decided_at = now(), revoked_by = 'student'
  WHERE student_id = v_uid AND status IN ('notified', 'linked', 'flagged_not_my_child');

  -- A linked parent who is being replaced by someone else is told, never dropped silently.
  -- #654: reached for a link the parent hasn't acknowledged yet (an acknowledged one
  -- is locked above), so the person behind a mistyped number hears it was removed.
  IF v_prev.id IS NOT NULL
     AND v_prev.status = 'linked'
     AND v_prev.parent_id IS NOT NULL
     AND v_prev.parent_id IS DISTINCT FROM v_parent_id THEN
    PERFORM public._student_parent_link_notify_removed(v_prev.parent_id, v_prev.id, v_uid);
  END IF;

  INSERT INTO public.student_parent_links (
    student_id, parent_id, requested_parent_phone, parent_email, status
  ) VALUES (
    v_uid,
    v_parent_id,
    v_digits,
    v_email,
    v_status
  )
  RETURNING id, flag_token INTO v_link_id, v_flag_token;

  SELECT left(COALESCE(NULLIF(btrim(full_name), ''), 'Student'), 40)
    INTO v_student_name
  FROM public.profiles WHERE id = v_uid;

  IF v_parent_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link
    ) VALUES (
      v_parent_id,
      'student_parent_linked',
      'system',
      v_student_name || ' added you as guardian on Famy',
      'Acknowledge or flag if this is not your child',
      v_student_name || ' added you as guardian on Famy',
      v_student_name || ' ضافك كولي أمر على فامي',
      'Acknowledge or flag if this is not your child',
      'تمام أو اختار «ده مش ابني» لو الطالب مش ابنك',
      jsonb_build_object('link_id', v_link_id, 'student_id', v_uid, 'student_name', v_student_name),
      '/student-parent-link?linkId=' || v_link_id::text
    );
  END IF;

  -- Same answer whether or not the phone belongs to a Famy account: the form must not
  -- tell a student who is on Famy.
  RETURN jsonb_build_object('link_id', v_link_id);
END;
$$;
REVOKE ALL ON FUNCTION public.register_parent_guardian_contact(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_parent_guardian_contact(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_parent_link(p_link_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_link public.student_parent_links%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.student_parent_links WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND OR v_link.status NOT IN ('notified', 'linked', 'flagged_not_my_child') THEN
    RAISE EXCEPTION 'Link not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_uid IS DISTINCT FROM v_link.student_id AND v_uid IS DISTINCT FROM v_link.parent_id THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;
  -- #636: a linked parent is locked for the student (the parent or an admin removes it).
  -- #654: only once the parent has acknowledged.
  IF v_uid IS NOT DISTINCT FROM v_link.student_id
     AND v_uid IS DISTINCT FROM v_link.parent_id
     AND v_link.status = 'linked'
     AND v_link.decided_at IS NOT NULL THEN
    RAISE EXCEPTION 'parent_link_locked' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.student_parent_links
  SET status = 'revoked',
      decided_at = now(),
      revoked_by = CASE WHEN v_uid = v_link.student_id THEN 'student' ELSE 'parent' END
  WHERE id = p_link_id;
  -- #654: reached for a link the parent hasn't acknowledged; they are told, never dropped silently.
  IF v_uid = v_link.student_id AND v_link.status = 'linked' AND v_link.parent_id IS NOT NULL THEN
    PERFORM public._student_parent_link_notify_removed(v_link.parent_id, p_link_id, v_link.student_id);
  END IF;
  RETURN jsonb_build_object('link_id', p_link_id, 'status', 'revoked');
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_parent_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_parent_link(uuid) TO authenticated;

-- ===========================================================================
-- #655: «بتدرس لمين؟» holds at booking, not only in matching
-- ===========================================================================
-- match_tutors_for_student hides a kids-only tutor from an adult and the reverse,
-- but a shared profile link went straight to checkout. create_booking now refuses
-- the mismatch with the same rule: the learner is the booker's child
-- (p_family_member_id) or, without one, the customer themself. 'all' fits both.
-- Placed right after the idempotent replay (a retry of an accepted booking still
-- returns it) and before the notice and eligibility checks, so the customer gets
-- this clear reason first. Changed in place; the rest of create_booking is untouched.
DO $do$
DECLARE
  v_fn regprocedure := 'public.create_booking(uuid,uuid,uuid,timestamptz,timestamptz,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text)'::regprocedure;
  v_def text;
  v_new text;
  v_decl_old constant text := E'  v_supervision text;\nBEGIN\n';
  v_decl_new constant text := E'  v_supervision text;\n  v_learner_audience text;\nBEGIN\n';
  v_anchor constant text := E'  SELECT s.min_hours_before_start INTO v_min_hours_before_start\n';
  v_check constant text :=
       E'  -- #655: a language tutor\'s audience (kids / adults / all) holds at booking too.\n'
    || E'  IF p_teaching_capability_id IS NOT NULL THEN\n'
    || E'    SELECT cap.learner_audience INTO v_learner_audience\n'
    || E'      FROM public.provider_teaching_capabilities cap\n'
    || E'     WHERE cap.id = p_teaching_capability_id\n'
    || E'       AND cap.provider_id = p_provider_id\n'
    || E'       AND cap.service_id = p_service_id;\n'
    || E'    IF v_learner_audience = ''kids'' AND p_family_member_id IS NULL THEN\n'
    || E'      RAISE EXCEPTION\n'
    || E'        ''BOOKING_AUDIENCE_KIDS_ONLY: This tutor teaches kids only.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    ELSIF v_learner_audience = ''adults'' AND p_family_member_id IS NOT NULL THEN\n'
    || E'      RAISE EXCEPTION\n'
    || E'        ''BOOKING_AUDIENCE_ADULTS_ONLY: This tutor teaches adults only.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'  END IF;\n\n'
    || E'  SELECT s.min_hours_before_start INTO v_min_hours_before_start\n';
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF (length(v_def) - length(replace(v_def, v_decl_old, ''))) / length(v_decl_old) <> 1 THEN
    RAISE EXCEPTION 'final r4: create_booking DECLARE anchor not found exactly once';
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'final r4: create_booking insert anchor not found exactly once';
  END IF;
  v_new := replace(replace(v_def, v_decl_old, v_decl_new), v_anchor, v_check);
  EXECUTE v_new;
END
$do$;

-- ===========================================================================
-- Hardening: a signed-in user can't rewrite their own birth date, email or
-- deletion mark directly
-- ===========================================================================
-- profiles_self_update lets the owner update their row through the API. These
-- three columns decide online-lesson age rules, contact and account deletion:
--   date_of_birth  may be set once while empty (the online DOB prompt on web and
--                  in the app); after that only an admin or a checked RPC;
--   deleted_at     only the deletion flow (anonymize_account, SECURITY DEFINER);
--   email          only the auth flows (handle_new_user, SECURITY DEFINER).
-- The trigger is SECURITY INVOKER on purpose: current_user is 'authenticated'
-- (or 'anon') only for a direct API write. SECURITY DEFINER RPCs run as their
-- owner and the service role is 'service_role', so those flows are untouched.
CREATE OR REPLACE FUNCTION public.tg_guard_profile_identity_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'PROFILE_FIELD_LOCKED: Email changes go through account settings.' USING ERRCODE = '42501';
  END IF;
  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'PROFILE_FIELD_LOCKED: Account deletion goes through the deletion flow.' USING ERRCODE = '42501';
  END IF;
  IF NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     AND OLD.date_of_birth IS NOT NULL
     AND public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'PROFILE_BIRTH_DATE_LOCKED: Date of birth is already set.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_guard_profile_identity_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_identity_fields ON public.profiles;
CREATE TRIGGER trg_guard_profile_identity_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_profile_identity_fields();

NOTIFY pgrst, 'reload schema';
