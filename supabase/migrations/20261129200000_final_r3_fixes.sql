-- Final audit round 3 fixes (#636, #630, #632).
--
-- Every function below is re-derived from its latest definition on main:
--   revoke_parent_link
--     20261125130000_student_parent_links.sql (only definition)
--   tg_capability_inherit_audience, provider_set_teaching_audience
--     20261129170000_languages_category_music_in_person.sql (only definition)
--   provider_save_teaching_group
--     20261013120000_provider_grouped_arabic_notifications.sql
-- Changes are marked with the issue number.

-- ===========================================================================
-- #636: a student can't remove a linked parent
-- ===========================================================================
-- Once the parent is linked on Famy, only the parent (in the app) or an admin
-- (admin_revoke_student_link) removes the link. The other student paths were
-- closed in #616 and stay closed:
--   register_parent_guardian_contact / update_parent_guardian_contact refuse
--     while a linked link exists ('parent_link_locked');
--   claim_parent_guardian_email_send sends nothing for a linked link;
--   flag_parent_link_by_token refuses a linked link.
-- The student can still withdraw a request the parent hasn't answered on Famy
-- ('notified' or 'flagged_not_my_child').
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
  IF v_uid IS NOT DISTINCT FROM v_link.student_id
     AND v_uid IS DISTINCT FROM v_link.parent_id
     AND v_link.status = 'linked' THEN
    RAISE EXCEPTION 'parent_link_locked' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.student_parent_links
  SET status = 'revoked',
      decided_at = now(),
      revoked_by = CASE WHEN v_uid = v_link.student_id THEN 'student' ELSE 'parent' END
  WHERE id = p_link_id;
  -- (Unreachable for a student since #636, kept so the parent is never dropped silently.)
  IF v_uid = v_link.student_id AND v_link.status = 'linked' AND v_link.parent_id IS NOT NULL THEN
    PERFORM public._student_parent_link_notify_removed(v_link.parent_id, p_link_id, v_link.student_id);
  END IF;
  RETURN jsonb_build_object('link_id', p_link_id, 'status', 'revoked');
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_parent_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_parent_link(uuid) TO authenticated;

-- ===========================================================================
-- #630: section changes go to the admin audit log
-- ===========================================================================
-- Same mechanism as services, zones, promo codes and the rest: the generic
-- tg_audit_changes trigger writes who, when, before and after. The admin's
-- optional note goes in through app.audit_reason (admin_update_category).
DROP TRIGGER IF EXISTS trg_audit_categories ON public.categories;
CREATE TRIGGER trg_audit_categories
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_changes();

-- One admin path for on/off, online on/off, names and order, with an optional note.
CREATE OR REPLACE FUNCTION public.admin_update_category(
  p_category_id uuid,
  p_is_active boolean DEFAULT NULL,
  p_online_allowed boolean DEFAULT NULL,
  p_name_en text DEFAULT NULL,
  p_name_ar text DEFAULT NULL,
  p_sort_order integer DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.categories%ROWTYPE;
  v_name_en text := NULLIF(btrim(p_name_en), '');
  v_name_ar text := NULLIF(btrim(p_name_ar), '');
  v_note text := left(NULLIF(btrim(p_note), ''), 500);
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;
  IF p_category_id IS NULL THEN
    RAISE EXCEPTION 'Category not found.' USING ERRCODE = 'P0002';
  END IF;
  IF p_is_active IS NULL AND p_online_allowed IS NULL AND p_name_en IS NULL
     AND p_name_ar IS NULL AND p_sort_order IS NULL THEN
    RAISE EXCEPTION 'CATEGORY_NOTHING_TO_CHANGE' USING ERRCODE = '22023';
  END IF;
  IF (p_name_en IS NOT NULL AND v_name_en IS NULL)
     OR (p_name_ar IS NOT NULL AND v_name_ar IS NULL) THEN
    RAISE EXCEPTION 'CATEGORY_NAME_REQUIRED' USING ERRCODE = '23514';
  END IF;
  IF length(v_name_en) > 80 OR length(v_name_ar) > 80 THEN
    RAISE EXCEPTION 'CATEGORY_NAME_TOO_LONG' USING ERRCODE = '23514';
  END IF;
  IF p_sort_order IS NOT NULL AND (p_sort_order < 0 OR p_sort_order > 1000) THEN
    RAISE EXCEPTION 'CATEGORY_SORT_INVALID' USING ERRCODE = '23514';
  END IF;

  -- The note (or nothing) is this change's reason in the audit log.
  PERFORM set_config('app.audit_reason', COALESCE(v_note, ''), true);

  UPDATE public.categories
     SET is_active = COALESCE(p_is_active, is_active),
         online_allowed = COALESCE(p_online_allowed, online_allowed),
         name_en = COALESCE(v_name_en, name_en),
         name_ar = COALESCE(v_name_ar, name_ar),
         sort_order = COALESCE(p_sort_order, sort_order)
   WHERE id = p_category_id
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('app.audit_reason', '', true);

  RETURN jsonb_build_object(
    'id', v_row.id,
    'is_active', v_row.is_active,
    'online_allowed', v_row.online_allowed,
    'name_en', v_row.name_en,
    'name_ar', v_row.name_ar,
    'sort_order', v_row.sort_order
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_category(uuid, boolean, boolean, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_category(uuid, boolean, boolean, text, text, integer, text) TO authenticated;

-- ===========================================================================
-- #632: «بتدرس لمين؟» is a required choice for a language
-- ===========================================================================
-- learner_audience defaults to 'all', so a row can't tell "the tutor chose
-- «الاتنين»" from "nobody asked". learner_audience_confirmed records that the
-- tutor chose. Existing rows keep their data: a language still on the silent
-- 'all' shows «حدد بتدرس لمين» in the tutor's «كمل ملفك» until they choose.
ALTER TABLE public.provider_teaching_capabilities
  ADD COLUMN IF NOT EXISTS learner_audience_confirmed boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.provider_teaching_capabilities.learner_audience_confirmed IS
  'True once the tutor chose the audience (kids, adults or both). A silent default stays false.';

-- kids / adults can only come from a tutor's choice.
UPDATE public.provider_teaching_capabilities
   SET learner_audience_confirmed = true
 WHERE learner_audience <> 'all'
   AND learner_audience_confirmed = false;

-- The tutor reads it for their own rows (row access is already limited by RLS).
GRANT SELECT (learner_audience_confirmed) ON public.provider_teaching_capabilities TO authenticated;

-- A new level for a language the tutor already teaches keeps that language's
-- audience and whether the tutor chose it (#632: a chosen one wins).
CREATE OR REPLACE FUNCTION public.tg_capability_inherit_audience()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_audience text;
  v_confirmed boolean;
BEGIN
  IF NEW.learner_audience = 'all' AND NOT COALESCE(NEW.learner_audience_confirmed, false) THEN
    SELECT c.learner_audience, c.learner_audience_confirmed
      INTO v_audience, v_confirmed
      FROM public.provider_teaching_capabilities c
     WHERE c.provider_id = NEW.provider_id
       AND c.service_id = NEW.service_id
       AND c.subject_id = NEW.subject_id
     ORDER BY c.learner_audience_confirmed DESC, c.updated_at DESC NULLS LAST
     LIMIT 1;
    IF FOUND THEN
      NEW.learner_audience := v_audience;
      NEW.learner_audience_confirmed := COALESCE(v_confirmed, false);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_capability_inherit_audience() FROM PUBLIC, anon, authenticated;

-- The tutor sets the audience for one language (service + subject) at once.
-- No re-review: it narrows who sees the tutor, it does not change price or subject.
-- #632: choosing (even «الاتنين» on a silent 'all') marks it as chosen.
CREATE OR REPLACE FUNCTION public.provider_set_teaching_audience(
  p_service_id uuid,
  p_subject_id uuid,
  p_audience text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider_id uuid;
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_audience IS NULL OR p_audience NOT IN ('kids', 'adults', 'all') THEN
    RAISE EXCEPTION 'TEACHING_AUDIENCE_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT p.id INTO v_provider_id FROM public.providers p WHERE p.profile_id = auth.uid();
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'PROVIDER_NOT_FOUND' USING ERRCODE = '42501';
  END IF;

  UPDATE public.provider_teaching_capabilities c
     SET learner_audience = p_audience,
         learner_audience_confirmed = true,
         updated_at = now()
   WHERE c.provider_id = v_provider_id
     AND c.service_id = p_service_id
     AND c.subject_id = p_subject_id
     AND (c.learner_audience IS DISTINCT FROM p_audience OR NOT c.learner_audience_confirmed);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.provider_set_teaching_audience(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_set_teaching_audience(uuid, uuid, text) TO authenticated;

-- #632: saving a language group needs the audience, unless the tutor already
-- chose it for that language. Replaces the 6-argument version (a 7th argument
-- with a default next to the old one would make PostgREST calls ambiguous).
DROP FUNCTION IF EXISTS public.provider_save_teaching_group(uuid, uuid, uuid, uuid[], int, integer);

CREATE OR REPLACE FUNCTION public.provider_save_teaching_group(
  p_service_id uuid,
  p_subject_id uuid,
  p_curriculum_id uuid,
  p_level_ids uuid[],
  p_session_duration_min int,
  p_session_price integer,
  p_learner_audience text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider_id uuid;
  v_onboarding_status public.provider_onboarding_status;
  v_level_id uuid;
  v_id uuid;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_changed boolean := false;
  v_is_language boolean;
BEGIN
  IF v_uid IS NULL OR public.has_role(v_uid, 'provider') IS NOT TRUE THEN
    RAISE EXCEPTION 'TEACHING_UNAUTHORIZED: Provider role required.' USING ERRCODE = '42501';
  END IF;
  SELECT id, onboarding_status INTO v_provider_id, v_onboarding_status FROM public.providers WHERE profile_id = v_uid FOR UPDATE;
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'TEACHING_UNAUTHORIZED: Provider profile required.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_level_ids), 0) = 0
     OR array_position(p_level_ids, NULL) IS NOT NULL
     OR cardinality(p_level_ids) <> (SELECT count(DISTINCT level_id) FROM unnest(p_level_ids) AS level_id) THEN
    RAISE EXCEPTION 'TEACHING_INVALID_LEVELS: Choose distinct non-empty levels.' USING ERRCODE = '23514';
  END IF;

  -- #632: a language needs «بتدرس لمين؟» (kids, adults or both); no silent default.
  SELECT COALESCE(s.code LIKE 'lang\_%', false) INTO v_is_language
    FROM public.teaching_subjects s WHERE s.id = p_subject_id;
  IF p_learner_audience IS NOT NULL AND p_learner_audience NOT IN ('kids', 'adults', 'all') THEN
    RAISE EXCEPTION 'TEACHING_AUDIENCE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(v_is_language, false)
     AND p_learner_audience IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.provider_teaching_capabilities c
        WHERE c.provider_id = v_provider_id
          AND c.service_id = p_service_id
          AND c.subject_id = p_subject_id
          AND c.learner_audience_confirmed
     ) THEN
    RAISE EXCEPTION 'TEACHING_AUDIENCE_REQUIRED' USING ERRCODE = '23514';
  END IF;

  PERFORM 1 FROM public.provider_teaching_capabilities
  WHERE provider_id = v_provider_id AND service_id = p_service_id
    AND subject_id = p_subject_id AND curriculum_id = p_curriculum_id
  ORDER BY id FOR UPDATE;

  FOREACH v_level_id IN ARRAY p_level_ids LOOP
    SELECT id INTO v_id FROM public.provider_teaching_capabilities
    WHERE provider_id = v_provider_id AND service_id = p_service_id
      AND subject_id = p_subject_id AND curriculum_id = p_curriculum_id
      AND level_id = v_level_id AND status = 'approved';
    -- The single-row upsert resets approval; never call it for an approved grade.
    IF v_id IS NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.provider_teaching_capabilities
        WHERE provider_id = v_provider_id AND service_id = p_service_id
          AND subject_id = p_subject_id AND curriculum_id = p_curriculum_id AND level_id = v_level_id
          AND status = 'pending' AND session_duration_min = p_session_duration_min AND session_price = p_session_price
      ) THEN v_changed := true; END IF;
      PERFORM public.provider_upsert_teaching_capability(
        p_service_id, p_subject_id, p_curriculum_id, v_level_id,
        p_session_duration_min, p_session_price
      );
      SELECT id INTO v_id FROM public.provider_teaching_capabilities
      WHERE provider_id = v_provider_id AND service_id = p_service_id
        AND subject_id = p_subject_id AND curriculum_id = p_curriculum_id AND level_id = v_level_id;
    END IF;
    v_ids := array_append(v_ids, v_id);
  END LOOP;

  DELETE FROM public.provider_teaching_capabilities
  WHERE provider_id = v_provider_id AND service_id = p_service_id
    AND subject_id = p_subject_id AND curriculum_id = p_curriculum_id
    AND NOT (level_id = ANY(p_level_ids)) AND status <> 'approved';

  -- #632: the chosen audience applies to the whole language (every level), no re-review.
  IF COALESCE(v_is_language, false) AND p_learner_audience IS NOT NULL THEN
    UPDATE public.provider_teaching_capabilities c
       SET learner_audience = p_learner_audience,
           learner_audience_confirmed = true,
           updated_at = now()
     WHERE c.provider_id = v_provider_id
       AND c.service_id = p_service_id
       AND c.subject_id = p_subject_id
       AND (c.learner_audience IS DISTINCT FROM p_learner_audience OR NOT c.learner_audience_confirmed);
  END IF;

  -- The provider row lock serializes group saves, including this unread-notice check.
  -- Applications receive the final decision notice; only approved providers need this update.
  IF v_changed AND v_onboarding_status = 'APPROVED' AND NOT EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.user_id = v_uid AND n.type = 'teaching_capability_pending' AND n.read_at IS NULL
      AND n.payload @> jsonb_build_object('provider_id', v_provider_id, 'service_id', p_service_id,
        'subject_id', p_subject_id, 'curriculum_id', p_curriculum_id)
  ) THEN
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      v_uid, 'teaching_capability_pending', 'provider',
      'Subject under review', 'We are reviewing the subject and grades you added.',
      'Subject under review', 'المادة قيد المراجعة',
      'We are reviewing the subject and grades you added.', 'بنراجع المادة والمراحل اللي ضفتها. هيوصلك إشعار لما نخلص.',
      jsonb_build_object('provider_id', v_provider_id, 'service_id', p_service_id, 'subject_id', p_subject_id, 'curriculum_id', p_curriculum_id, 'capability_ids', to_jsonb(v_ids)),
      '/pro/setup/subjects'
    );
  END IF;
  RETURN jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.provider_save_teaching_group(uuid, uuid, uuid, uuid[], int, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_save_teaching_group(uuid, uuid, uuid, uuid[], int, integer, text) TO authenticated;

-- #632: the add-service request («اطلب خدمة جديدة») passes each group's audience.
-- provider_request_service is re-derived in place from its live definition
-- (20261128130000_quran_music_categories.sql, category list extended in place by
-- 20261129170000); only the provider_save_teaching_group call changes. The
-- migration fails if the call isn't found, so a rewrite is never skipped.
DO $do$
DECLARE
  v_fn regprocedure := 'public.provider_request_service(uuid,jsonb,uuid)'::regprocedure;
  v_def text;
  v_new text;
  v_old_call constant text := E'(v_group->>''session_price'')::int\n      );';
  v_new_call constant text := E'(v_group->>''session_price'')::int,\n        NULLIF(btrim(v_group->>''learner_audience''), '''')\n      );';
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF (length(v_def) - length(replace(v_def, v_old_call, ''))) / length(v_old_call) <> 1 THEN
    RAISE EXCEPTION 'final r3: provider_save_teaching_group call not found exactly once in %', v_fn;
  END IF;
  v_new := replace(v_def, v_old_call, v_new_call);
  EXECUTE v_new;
END
$do$;

NOTIFY pgrst, 'reload schema';
