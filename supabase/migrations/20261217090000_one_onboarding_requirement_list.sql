-- One requirement list for provider onboarding (#894 PR 1, journey b).
--
-- Before: provider_onboarding_submittable (submit) and
-- provider_onboarding_completion (approval) were two copies that disagreed.
-- Approval also demanded a profile photo, a birth date, babysitting details
-- (max children + age groups), an elder-care type and distinct reference
-- phones, so a provider could submit an application the admin could never
-- approve (journey b: "babysitting_details_required" with approve-all disabled).
-- Elder care also needs a gender and an allowed care type: without them the
-- service approval inside approve-all raised PROVIDER_SERVICE_INELIGIBLE (#919).
--
-- Now both read public.provider_onboarding_requirements, the single list of
-- PROVIDER-SIDE requirements. Submit and approval agree by construction.
-- Items that belong to approval ONLY are the admin's own review work and are
-- listed in one place, admin_approve_provider_application_all below:
--   * reviewing the provider's pending documents (approved there, audited
--     through admin_review_provider_document),
--   * deciding pending provider services and teaching groups.
--
-- admin_approve_provider_application_all now approves, in one transaction,
-- the pending documents, pending services, pending teaching groups and the
-- provider. It refuses with SQLSTATE 23514 and the missing items in DETAIL
-- (HINT 'onboarding_incomplete') when a provider-side requirement is missing.
-- It only touches rows the provider created (status 'pending').
--
-- Bodies come from the latest definitions (20261214180000 for both, with the
-- provider_price_bounds patch applied by 20261215120000,
-- readiness functions, 20261013130000 for approve-all). Grants unchanged.
-- No data is changed. Safe to re-run.

-- Internal: no auth check, not callable by clients. Callers check access.
CREATE OR REPLACE FUNCTION public.provider_onboarding_requirements(p_provider_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider public.providers;
  v_profile public.profiles;
  v_details public.provider_onboarding_details;
  v_service_count int;
  v_zone_count int;
  v_babysitting boolean;
  v_elder_care boolean;
  v_errors jsonb := '{}'::jsonb;
  v_missing text[] := ARRAY[]::text[];
  v_complete boolean := true;
BEGIN
  SELECT * INTO v_provider
  FROM public.providers
  WHERE id = p_provider_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_provider.profile_id;
  SELECT * INTO v_details
  FROM public.provider_onboarding_details
  WHERE provider_id = p_provider_id;

  IF v_profile.full_name IS NULL OR btrim(v_profile.full_name) = '' THEN
    v_errors := v_errors || jsonb_build_object('personal', 'legal_name_required');
    v_missing := array_append(v_missing, 'legal_name_required');
    v_complete := false;
  END IF;
  IF v_profile.phone IS NULL OR btrim(v_profile.phone) = '' THEN
    v_errors := v_errors || jsonb_build_object('personal', 'phone_required');
    v_missing := array_append(v_missing, 'phone_required');
    v_complete := false;
  END IF;
  -- Area and full address are no longer required (Issue #894).
  IF v_details.provider_id IS NULL OR v_details.date_of_birth IS NULL THEN
    v_errors := v_errors || jsonb_build_object('personal', 'personal_details_incomplete');
    v_missing := array_append(v_missing, 'personal_details_incomplete');
    v_complete := false;
  END IF;
  IF v_profile.avatar_url IS NULL OR btrim(v_profile.avatar_url) = '' THEN
    v_errors := v_errors || jsonb_build_object('personal', 'profile_photo_required');
    v_missing := array_append(v_missing, 'profile_photo_required');
    v_complete := false;
  END IF;

  SELECT count(*) INTO v_service_count
  FROM public.provider_services ps
  JOIN public.services s ON s.id = ps.service_id
  JOIN public.categories c ON c.id = s.category_id
  WHERE ps.provider_id = p_provider_id
    AND s.is_active
    AND c.is_active
    AND public.is_phase1_category_slug(c.slug);
  IF v_service_count < 1 THEN
    v_errors := v_errors || jsonb_build_object('services', 'service_required');
    v_missing := array_append(v_missing, 'service_required');
    v_complete := false;
  END IF;

  -- Same price rule as provider_onboarding_submittable.
  IF EXISTS (
    SELECT 1
    FROM public.provider_services ps
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    CROSS JOIN LATERAL (
      SELECT CASE
        WHEN v_provider.offering_mode = 'online'
          THEN COALESCE(ps.online_price_override, ps.price_override)
        ELSE COALESCE(ps.price_override, v_provider.hourly_rate)
      END AS price
    ) eff
    WHERE ps.provider_id = p_provider_id
      AND s.is_active
      AND c.is_active
      AND public.is_phase1_category_slug(c.slug)
      AND c.slug NOT IN ('tutoring', 'quran', 'music', 'languages')
      AND s.provider_pricing_allowed
      AND (
        eff.price IS NULL
        OR eff.price <= 0
        OR ((public.provider_price_bounds(p_provider_id, s.id)).min_price IS NOT NULL AND eff.price < (public.provider_price_bounds(p_provider_id, s.id)).min_price)
        OR ((public.provider_price_bounds(p_provider_id, s.id)).max_price IS NOT NULL AND eff.price > (public.provider_price_bounds(p_provider_id, s.id)).max_price)
      )
  ) THEN
    v_errors := v_errors || jsonb_build_object('services', 'provider_price_invalid');
    v_missing := array_append(v_missing, 'provider_price_invalid');
    v_complete := false;
  END IF;

  -- Experience (bio and years) is optional; only reject an invalid value.
  IF COALESCE(v_provider.years_experience, 0) < 0 THEN
    v_errors := v_errors || jsonb_build_object('experience', 'experience_incomplete');
    v_missing := array_append(v_missing, 'experience_incomplete');
    v_complete := false;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.provider_services ps
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    WHERE ps.provider_id = p_provider_id
      AND c.slug = 'babysitting'
  ) INTO v_babysitting;

  IF v_babysitting AND (
    v_provider.max_children_per_booking IS NULL
    OR NOT EXISTS (
      SELECT 1
      FROM public.provider_age_group_capabilities c
      WHERE c.provider_id = p_provider_id
    )
  ) THEN
    v_errors := v_errors || jsonb_build_object('experience', 'babysitting_details_required');
    v_missing := array_append(v_missing, 'babysitting_details_required');
    v_complete := false;
  END IF;

  SELECT count(*) INTO v_zone_count
  FROM public.zone_providers zp
  JOIN public.zones z ON z.id = zp.zone_id
  WHERE zp.provider_id = p_provider_id AND z.is_active;

  IF v_provider.offering_mode <> 'online' AND v_zone_count < 1 THEN
    v_errors := v_errors || jsonb_build_object('coverage', 'zone_required');
    v_missing := array_append(v_missing, 'zone_required');
    v_complete := false;
  END IF;

  -- Online work: the governorate is the location. Either store counts
  -- (set_my_governorate writes providers.governorate; setup writes details).
  IF v_provider.offering_mode IN ('online', 'both')
     AND NULLIF(btrim(v_details.governorate), '') IS NULL
     AND NULLIF(btrim(v_provider.governorate), '') IS NULL THEN
    v_errors := v_errors || jsonb_build_object('location', 'governorate_required');
    v_missing := array_append(v_missing, 'governorate_required');
    v_complete := false;
  END IF;

  -- References are optional; when given, their phones must stay distinct.
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT public.normalize_reference_phone(phone) AS norm_phone, count(*) AS c
      FROM public.provider_references
      WHERE provider_id = p_provider_id
      GROUP BY 1
      HAVING count(*) > 1
    ) dup
  ) THEN
    v_errors := v_errors || jsonb_build_object('references', 'duplicate_reference_phones');
    v_missing := array_append(v_missing, 'duplicate_reference_phones');
    v_complete := false;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.provider_services ps
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    WHERE ps.provider_id = p_provider_id
      AND c.slug = 'elderly-care'
  ) INTO v_elder_care;

  -- Approval only: an elder-care provider must have chosen nurse or companion
  -- (set in setup through provider_set_elder_care_terms, not in apply), so a
  -- NULL care_type cannot skip the nursing documents rule below.
  IF v_elder_care AND v_provider.care_type IS NULL THEN
    v_errors := v_errors || jsonb_build_object('elder_care', 'elder_care_type_required');
    v_missing := array_append(v_missing, 'elder_care_type_required');
    v_complete := false;
  END IF;
  -- Elder care service approval runs tg_guard_provider_services, which raises
  -- PROVIDER_SERVICE_INELIGIBLE unless provider_elder_care_nurse_verified()
  -- holds (20261215120000). Its provider-side parts are listed here so they
  -- show at submit and in the admin missing list instead of as a raw error:
  -- a gender (male/female), and companions only while companions are allowed.
  -- The approved-document parts are the admin's review, done by approve-all.
  IF v_elder_care
     AND COALESCE(NULLIF(btrim(v_details.gender), ''), '') NOT IN ('male', 'female') THEN
    v_errors := v_errors || jsonb_build_object('gender', 'gender_required');
    v_missing := array_append(v_missing, 'gender_required');
    v_complete := false;
  END IF;
  IF v_elder_care
     AND v_provider.care_type = 'companion'::public.provider_care_type
     AND NOT public.elder_care_allow_companions() THEN
    v_errors := v_errors || jsonb_build_object('elder_care', 'elder_care_companion_unavailable');
    v_missing := array_append(v_missing, 'elder_care_companion_unavailable');
    v_complete := false;
  END IF;

  -- Nursing documents only while an elder-care service is selected: a stale
  -- care_type = 'nurse' (care_type cannot be cleared) must not block a
  -- provider who switched to another category.
  IF v_elder_care
     AND v_provider.care_type = 'nurse'::public.provider_care_type AND (
    NOT EXISTS (
      SELECT 1
      FROM public.provider_documents d
      WHERE d.provider_id = p_provider_id AND d.type = 'nursing_syndicate_card'
    )
    OR NOT EXISTS (
      SELECT 1
      FROM public.provider_documents d
      WHERE d.provider_id = p_provider_id AND d.type = 'nursing_qualification'
    )
  ) THEN
    v_errors := v_errors || jsonb_build_object('nursing', 'nursing_documents_required');
    v_missing := array_append(v_missing, 'nursing_documents_required');
    v_complete := false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.type = 'id_card_front'
  ) THEN
    v_errors := v_errors || jsonb_build_object('documents', 'national_id_required');
    v_missing := array_append(v_missing, 'national_id_required');
    v_complete := false;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.type = 'id_card_back'
  ) THEN
    v_errors := v_errors || jsonb_build_object('documents', 'national_id_required');
    v_missing := array_append(v_missing, 'national_id_required');
    v_complete := false;
  END IF;

  IF v_details.accuracy_confirmed_at IS NULL THEN
    v_errors := v_errors || jsonb_build_object('review', 'accuracy_confirmation_required');
    v_missing := array_append(v_missing, 'accuracy_confirmation_required');
    v_complete := false;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'complete', v_complete,
    'errors', v_errors,
    'missing', to_jsonb(ARRAY(SELECT DISTINCT unnest(v_missing) ORDER BY 1))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.provider_onboarding_requirements(uuid)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.provider_onboarding_submittable(p_provider_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.providers p
      WHERE p.id = p_provider_id AND p.profile_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
    END IF;
  END IF;
  -- Price limits come from provider_price_bounds inside provider_onboarding_requirements; this
  -- note also keeps a re-run of 20261215120000 (it skips bodies that mention it) a no-op.
  RETURN public.provider_onboarding_requirements(p_provider_id);
END;
$$;

REVOKE ALL ON FUNCTION public.provider_onboarding_submittable(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_onboarding_submittable(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.provider_onboarding_completion(p_provider_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.providers p
      WHERE p.id = p_provider_id AND p.profile_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
    END IF;
  END IF;
  -- Price limits come from provider_price_bounds inside provider_onboarding_requirements; this
  -- note also keeps a re-run of 20261215120000 (it skips bodies that mention it) a no-op.
  RETURN public.provider_onboarding_requirements(p_provider_id);
END;
$$;

REVOKE ALL ON FUNCTION public.provider_onboarding_completion(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_onboarding_completion(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_approve_provider_application_all(p_provider_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile_id uuid;
  v_status text;
  v_requirements jsonb;
  v_document_id uuid;
  v_service_id uuid;
  v_group record;
  v_document_count integer := 0;
  v_service_count integer := 0;
  v_group_count integer := 0;
BEGIN
  IF v_uid IS NULL OR public.has_role(v_uid, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_provider_id IS NULL THEN
    RAISE EXCEPTION 'Provider not found.' USING ERRCODE = '42501';
  END IF;

  -- This lock serializes the decision with provider submission. Existing RPCs
  -- keep their own validation, mandatory-requirement gates and audit trail.
  SELECT p.profile_id, p.onboarding_status::text INTO v_profile_id, v_status
    FROM public.providers p WHERE p.id = p_provider_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Provider not found.' USING ERRCODE = '42501';
  END IF;
  IF v_profile_id = v_uid THEN
    RAISE EXCEPTION 'Administrators cannot approve their own provider application.' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('SUBMITTED', 'UNDER_REVIEW') THEN
    RAISE EXCEPTION 'Only submitted or in-review applications can be approved.' USING ERRCODE = '23514';
  END IF;

  -- Provider-side requirements: the same list the provider saw at submit.
  v_requirements := public.provider_onboarding_requirements(p_provider_id);
  IF NOT COALESCE((v_requirements->>'complete')::boolean, false) THEN
    RAISE EXCEPTION 'Application is incomplete.'
      USING ERRCODE = '23514',
            DETAIL = COALESCE(v_requirements->>'missing', '[]'),
            HINT = 'onboarding_incomplete';
  END IF;

  -- A teaching group cannot be approved without a reviewable provider-service
  -- relationship. Rejected/suspended services are not silently revived.
  IF EXISTS (
    SELECT 1 FROM public.provider_teaching_capabilities c
    WHERE c.provider_id = p_provider_id AND c.status = 'pending'
      AND NOT EXISTS (
        SELECT 1 FROM public.provider_services ps
        WHERE ps.provider_id = p_provider_id AND ps.service_id = c.service_id
          AND ps.status IN ('pending', 'approved')
      )
  ) THEN
    RAISE EXCEPTION 'Pending teaching group has no reviewable provider service.' USING ERRCODE = '23514';
  END IF;

  -- Approval-only item 1: the documents the provider submitted and that are
  -- still waiting. Same RPC and audit event as approving one document.
  FOR v_document_id IN
    SELECT d.id FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.status = 'pending' ORDER BY d.id
  LOOP
    PERFORM public.admin_review_provider_document(v_document_id, 'approved', NULL, NULL);
    v_document_count := v_document_count + 1;
  END LOOP;

  -- Approval-only item 2: pending services and teaching groups.
  FOR v_service_id IN
    SELECT ps.id FROM public.provider_services ps
    WHERE ps.provider_id = p_provider_id AND ps.status = 'pending' ORDER BY ps.id
  LOOP
    PERFORM public.admin_set_provider_service_status(v_service_id, 'approved', NULL);
    v_service_count := v_service_count + 1;
  END LOOP;

  FOR v_group IN
    SELECT array_agg(c.id ORDER BY c.id) AS ids
    FROM public.provider_teaching_capabilities c
    WHERE c.provider_id = p_provider_id AND c.status = 'pending'
    GROUP BY c.provider_id, c.service_id, c.subject_id, c.curriculum_id,
      c.session_duration_min, c.session_price
    ORDER BY c.service_id, c.subject_id, c.curriculum_id,
      c.session_duration_min, c.session_price
  LOOP
    PERFORM public.admin_review_teaching_group(v_group.ids, 'approved', NULL);
    v_group_count := v_group_count + 1;
  END LOOP;

  PERFORM public.admin_provider_onboarding_action(p_provider_id, 'approve', NULL, NULL, NULL);

  -- A function call executes in one transaction. Any raised exception rolls
  -- back documents, services, groups, onboarding state, audit rows and notifications.
  RETURN jsonb_build_object('approved_documents', v_document_count,
                            'approved_services', v_service_count,
                            'approved_teaching_groups', v_group_count);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_approve_provider_application_all(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_approve_provider_application_all(uuid)
  TO authenticated;
