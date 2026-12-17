-- One requirement list for provider onboarding (#894 PR 1, journey b).
--
-- Before: provider_onboarding_submittable (submit) and
-- provider_onboarding_completion (approval) were two copies that disagreed.
-- Approval also demanded a profile photo, a birth date, babysitting details
-- (max children + age groups), an elder-care type and distinct reference
-- phones, so a provider could submit an application the admin could never
-- approve (journey b: "babysitting_details_required" with approve-all disabled).
-- A provider-priced service needs its own price (price_override, or the online
-- override for online work) inside the service range; the hourly_rate
-- placeholder no longer counts. A rejected document does not count as present: the provider must upload a
-- new one (otherwise approve-all hit PROVIDER_SERVICE_INELIGIBLE on a rejected
-- nursing card). Elder care also needs a gender and an allowed care type: without them the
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
        -- The provider's own price only: providers.hourly_rate is a placeholder
        -- (1) on Production, and booking falls back to it when price_override
        -- is NULL, so a provider-priced service needs a real price_override.
        ELSE ps.price_override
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
        AND d.status::text <> 'rejected'
    )
    OR NOT EXISTS (
      SELECT 1
      FROM public.provider_documents d
      WHERE d.provider_id = p_provider_id AND d.type = 'nursing_qualification'
        AND d.status::text <> 'rejected'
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
        AND d.status::text <> 'rejected'
  ) THEN
    v_errors := v_errors || jsonb_build_object('documents', 'national_id_required');
    v_missing := array_append(v_missing, 'national_id_required');
    v_complete := false;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.type = 'id_card_back'
        AND d.status::text <> 'rejected'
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

-- ---------------------------------------------------------------------------
-- provider_save_onboarding_section: full latest body (20261216230000) with the
-- 'experience' section made key-based. Before, a save without previous_work
-- set it to NULL and a save without languages set it to {} (COALESCE of an
-- empty ARRAY(...) is not NULL), so the wizard's babysitting save wiped them.
-- Every other branch, the grants and search_path are unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provider_save_onboarding_section(
  p_section text,
  p_payload jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider public.providers;
  v_service_id uuid;
  v_zone_id uuid;
  v_ref jsonb;
  v_i int := 0;
  v_norm_phones text[] := ARRAY[]::text[];
  v_norm_phone text;
  v_cap jsonb;
  v_code text;
  v_codes text[] := ARRAY[]::text[];
  v_years int;
  v_note text;
  v_max int;
  v_existing public.provider_age_group_capabilities;
  v_babysitting boolean;
  v_deferred boolean;
  v_previous_marker text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Provider authorization required.' USING ERRCODE = '42501';
  END IF;
  IF public.is_admin_account(v_uid) THEN
    RAISE EXCEPTION 'admin_account_restricted' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.has_role(v_uid, 'provider') THEN
    RAISE EXCEPTION 'Provider authorization required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_provider FROM public.providers WHERE profile_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Provider profile not found.' USING ERRCODE = '42501'; END IF;
  v_deferred := v_provider.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW')
    AND p_section IN ('personal', 'experience', 'references');
  IF NOT public.provider_onboarding_editable(v_provider.onboarding_status) AND NOT v_deferred THEN
    RAISE EXCEPTION 'Application is not editable in the current status.' USING ERRCODE = '42501';
  END IF;

  v_previous_marker := current_setting('app.provider_deferred_save', true);
  IF v_deferred THEN PERFORM set_config('app.provider_deferred_save', '1', true); END IF;

  INSERT INTO public.provider_onboarding_details (provider_id) VALUES (v_provider.id)
  ON CONFLICT (provider_id) DO NOTHING;

  IF p_section = 'personal'
     AND p_payload ? 'gender'
     AND NULLIF(btrim(p_payload->>'gender'), '') IS NOT NULL
     AND btrim(p_payload->>'gender') NOT IN ('male', 'female') THEN
    RAISE EXCEPTION 'PROVIDER_GENDER_INVALID' USING ERRCODE = '23514';
  END IF;

  IF p_section = 'personal' THEN
    UPDATE public.profiles SET full_name = COALESCE(p_payload->>'legal_name', full_name)
    WHERE id = v_uid AND public.provider_onboarding_editable(v_provider.onboarding_status);
    UPDATE public.provider_onboarding_details SET
      date_of_birth = CASE WHEN p_payload ? 'date_of_birth' THEN (p_payload->>'date_of_birth')::date ELSE date_of_birth END,
      gender = CASE WHEN p_payload ? 'gender' THEN NULLIF(btrim(p_payload->>'gender'), '') ELSE gender END,
      governorate = CASE WHEN p_payload ? 'governorate' THEN NULLIF(btrim(p_payload->>'governorate'), '') ELSE governorate END,
      area = CASE WHEN p_payload ? 'area' THEN NULLIF(btrim(p_payload->>'area'), '') ELSE area END,
      full_address = CASE WHEN p_payload ? 'full_address' THEN NULLIF(btrim(p_payload->>'full_address'), '') ELSE full_address END,
      updated_at = now()
    WHERE provider_id = v_provider.id;
    UPDATE public.providers SET city = COALESCE(NULLIF(btrim(p_payload->>'area'), ''), city) WHERE id = v_provider.id;
  ELSIF p_section = 'experience' THEN
    -- Partial saves (the apply wizard sends only max children and ages) must
    -- not wipe other fields: each column changes only when its key is sent.
    -- An explicit null or empty value still clears it.
    UPDATE public.providers SET
      years_experience = CASE WHEN p_payload ? 'years_experience'
        THEN NULLIF(btrim(p_payload->>'years_experience'), '')::int ELSE years_experience END,
      bio_en = CASE WHEN p_payload ? 'bio_en' THEN p_payload->>'bio_en' ELSE bio_en END,
      bio_ar = CASE WHEN p_payload ? 'bio_ar' THEN p_payload->>'bio_ar' ELSE bio_ar END,
      languages = CASE WHEN p_payload ? 'languages' THEN
          CASE WHEN jsonb_typeof(p_payload->'languages') = 'array'
            THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'languages'))
            ELSE ARRAY[]::text[] END
        ELSE languages END
    WHERE id = v_provider.id;
    UPDATE public.provider_onboarding_details SET
      previous_work = CASE WHEN p_payload ? 'previous_work'
        THEN NULLIF(btrim(p_payload->>'previous_work'), '') ELSE previous_work END,
      newborn_experience = CASE WHEN p_payload ? 'newborn_experience'
        THEN (p_payload->>'newborn_experience')::boolean ELSE newborn_experience END,
      first_aid_training = CASE WHEN p_payload ? 'first_aid_training'
        THEN (p_payload->>'first_aid_training')::boolean ELSE first_aid_training END,
      updated_at = now()
    WHERE provider_id = v_provider.id;

    SELECT EXISTS (
      SELECT 1 FROM public.provider_services ps
      JOIN public.services s ON s.id = ps.service_id
      JOIN public.categories c ON c.id = s.category_id
      WHERE ps.provider_id = v_provider.id AND c.slug = 'babysitting'
    ) INTO v_babysitting;

    IF p_payload ? 'max_children_per_booking' THEN
      IF p_payload->'max_children_per_booking' IS NULL
         OR jsonb_typeof(p_payload->'max_children_per_booking') = 'null'
         OR NULLIF(btrim(p_payload->>'max_children_per_booking'), '') IS NULL THEN
        v_max := NULL;
      ELSE
        BEGIN
          v_max := (p_payload->>'max_children_per_booking')::int;
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION 'max_children_per_booking must be an integer between 1 and 20.' USING ERRCODE = '23514';
        END;
        IF v_max < 1 OR v_max > 20 THEN
          RAISE EXCEPTION 'max_children_per_booking must be an integer between 1 and 20.' USING ERRCODE = '23514';
        END IF;
      END IF;
      IF v_max IS NULL AND v_babysitting THEN
        RAISE EXCEPTION 'max_children_per_booking must be an integer between 1 and 20.' USING ERRCODE = '23514';
      END IF;
      PERFORM set_config('app.max_children_declaration', '1', true);
      UPDATE public.providers SET max_children_per_booking = v_max WHERE id = v_provider.id;
    END IF;

    IF p_payload ? 'age_group_capabilities' THEN
      IF jsonb_typeof(p_payload->'age_group_capabilities') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'age_group_capabilities must be an array.' USING ERRCODE = '23514';
      END IF;

      PERFORM pg_advisory_xact_lock(hashtext('age-cap:' || v_provider.id::text));
      PERFORM 1 FROM public.provider_age_group_capabilities
        WHERE provider_id = v_provider.id FOR UPDATE;

      FOR v_cap IN SELECT jsonb_array_elements(p_payload->'age_group_capabilities') LOOP
        IF jsonb_typeof(v_cap) IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'Each age group capability must be an object.' USING ERRCODE = '23514';
        END IF;
        v_code := NULLIF(btrim(v_cap->>'code'), '');
        IF v_code IS NULL THEN
          RAISE EXCEPTION 'Age group code is required.' USING ERRCODE = '23514';
        END IF;
        IF v_code = ANY (v_codes) THEN
          RAISE EXCEPTION 'Duplicate age group capability: %', v_code USING ERRCODE = '23514';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.child_age_groups g WHERE g.code = v_code AND g.is_active) THEN
          RAISE EXCEPTION 'Unknown or inactive age group: %', v_code USING ERRCODE = '23514';
        END IF;
        IF v_cap ? 'years_experience'
           AND v_cap->'years_experience' IS NOT NULL
           AND jsonb_typeof(v_cap->'years_experience') <> 'null'
           AND NULLIF(btrim(v_cap->>'years_experience'), '') IS NOT NULL THEN
          BEGIN
            v_years := (v_cap->>'years_experience')::int;
          EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION 'years_experience must be an integer between 0 and 60.' USING ERRCODE = '23514';
          END;
          IF v_years < 0 OR v_years > 60 THEN
            RAISE EXCEPTION 'years_experience must be an integer between 0 and 60.' USING ERRCODE = '23514';
          END IF;
        ELSE
          v_years := NULL;
        END IF;
        v_note := NULLIF(btrim(v_cap->>'note'), '');
        IF v_note IS NOT NULL AND length(v_note) > 300 THEN
          RAISE EXCEPTION 'Capability note must be 300 characters or fewer.' USING ERRCODE = '23514';
        END IF;
        v_codes := array_append(v_codes, v_code);

        SELECT * INTO v_existing
        FROM public.provider_age_group_capabilities
        WHERE provider_id = v_provider.id AND age_group_code = v_code;

        IF NOT FOUND THEN
          INSERT INTO public.provider_age_group_capabilities (
            provider_id, age_group_code, years_experience, note
          ) VALUES (v_provider.id, v_code, v_years, v_note);
        ELSIF v_existing.verified_at IS NOT NULL OR v_existing.verified_by IS NOT NULL THEN
          NULL;
        ELSE
          UPDATE public.provider_age_group_capabilities SET
            years_experience = v_years,
            note = v_note
          WHERE id = v_existing.id;
        END IF;
      END LOOP;

      DELETE FROM public.provider_age_group_capabilities
      WHERE provider_id = v_provider.id
        AND verified_at IS NULL
        AND verified_by IS NULL
        AND (cardinality(v_codes) = 0 OR age_group_code <> ALL (v_codes));

      UPDATE public.provider_onboarding_details SET
        child_age_groups = COALESCE((
          SELECT array_agg(c.age_group_code ORDER BY g.sort_order)
          FROM public.provider_age_group_capabilities c
          JOIN public.child_age_groups g ON g.code = c.age_group_code
          WHERE c.provider_id = v_provider.id
        ), ARRAY[]::text[]),
        updated_at = now()
      WHERE provider_id = v_provider.id;
    ELSIF p_payload ? 'child_age_groups' THEN
      UPDATE public.provider_onboarding_details SET
        child_age_groups = COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_payload->'child_age_groups')), child_age_groups),
        updated_at = now()
      WHERE provider_id = v_provider.id;
    END IF;
  ELSIF p_section = 'services' THEN
    FOR v_service_id IN SELECT (value)::uuid FROM jsonb_array_elements_text(COALESCE(p_payload->'service_ids', '[]'::jsonb)) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.services s JOIN public.categories c ON c.id = s.category_id
        WHERE s.id = v_service_id AND s.is_active AND c.is_active AND public.is_phase1_category_slug(c.slug)
      ) THEN
        RAISE EXCEPTION 'Invalid or inactive service selection.' USING ERRCODE = '23514';
      END IF;
      INSERT INTO public.provider_services (provider_id, service_id, status)
      VALUES (v_provider.id, v_service_id, 'pending') ON CONFLICT (provider_id, service_id) DO NOTHING;
    END LOOP;
  ELSIF p_section = 'coverage' THEN
    PERFORM public.replace_provider_zone_coverage(
      v_provider.id,
      ARRAY(
        SELECT (value)::uuid
        FROM jsonb_array_elements_text(COALESCE(p_payload->'zone_ids', '[]'::jsonb))
      )
    );
  ELSIF p_section = 'references' THEN
    DELETE FROM public.provider_references WHERE provider_id = v_provider.id;
    FOR v_ref IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'references', '[]'::jsonb)) LOOP
      IF btrim(COALESCE(v_ref->>'full_name', '')) = ''
         AND btrim(COALESCE(v_ref->>'relationship', '')) = ''
         AND btrim(COALESCE(v_ref->>'phone', '')) = ''
         AND btrim(COALESCE(v_ref->>'notes', '')) = '' THEN
        CONTINUE;
      END IF;
      v_norm_phone := public.normalize_reference_phone(v_ref->>'phone');
      IF v_norm_phone IS NULL OR btrim(v_norm_phone) = '' THEN
        RAISE EXCEPTION 'Reference phone is required.' USING ERRCODE = '23514';
      END IF;
      IF v_norm_phone = ANY(v_norm_phones) THEN
        RAISE EXCEPTION 'Reference phone numbers must be distinct.' USING ERRCODE = '23514';
      END IF;
      v_norm_phones := array_append(v_norm_phones, v_norm_phone);
      v_i := v_i + 1;
      INSERT INTO public.provider_references (provider_id, full_name, relationship, phone, notes, sort_order)
      VALUES (
        v_provider.id, btrim(v_ref->>'full_name'), btrim(v_ref->>'relationship'),
        v_norm_phone, NULLIF(btrim(v_ref->>'notes'), ''), v_i
      );
    END LOOP;
    -- References are optional: an empty list clears them.
  ELSIF p_section = 'review' THEN
    UPDATE public.provider_onboarding_details SET
      accuracy_confirmed_at = CASE WHEN COALESCE((p_payload->>'confirmed')::boolean, false) THEN now() ELSE NULL END,
      updated_at = now()
    WHERE provider_id = v_provider.id;
  ELSE
    RAISE EXCEPTION 'Unknown onboarding section.' USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.provider_deferred_save', COALESCE(v_previous_marker, ''), true);
  PERFORM set_config('app.onboarding_internal_call', '1', true);
  PERFORM public.log_provider_onboarding_event(
    v_provider.id, v_uid, 'provider', 'section_updated', v_provider.onboarding_status, v_provider.onboarding_status,
    jsonb_build_object('section', p_section)
  );

  RETURN public.provider_onboarding_completion(v_provider.id);
END;
$$;

REVOKE ALL ON FUNCTION public.provider_save_onboarding_section(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_save_onboarding_section(text, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- provider_submit_onboarding: latest full body (20261007100000) plus the full
-- 'missing' list from provider_onboarding_requirements on a refused submit.
-- 'errors' has one key per section, so a second missing item in the same
-- section was lost. Grants unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provider_submit_onboarding()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider public.providers;
  v_completion jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'provider') THEN
    RAISE EXCEPTION 'Provider authorization required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_provider FROM public.providers WHERE profile_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Provider profile not found.' USING ERRCODE = '42501'; END IF;

  IF v_provider.onboarding_status NOT IN ('DRAFT', 'NEEDS_CHANGES') THEN
    IF v_provider.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') THEN
      RETURN jsonb_build_object('ok', true, 'already_submitted', true, 'status', v_provider.onboarding_status);
    END IF;
    RAISE EXCEPTION 'Application cannot be submitted in the current status.' USING ERRCODE = '42501';
  END IF;

  v_completion := public.provider_onboarding_submittable(v_provider.id);
  IF NOT COALESCE((v_completion->>'complete')::boolean, false) THEN
    -- 'errors' keeps one code per section (older clients); 'missing' lists
    -- every missing item, so the wizards can show all of them at once.
    RETURN jsonb_build_object(
      'ok', false,
      'errors', v_completion->'errors',
      'missing', COALESCE(v_completion->'missing', '[]'::jsonb)
    );
  END IF;

  PERFORM set_config('app.onboarding_internal_call', '1', true);
  PERFORM public.apply_provider_onboarding_status(
    v_provider.id, 'SUBMITTED', v_uid, 'provider', 'submitted', NULL, NULL, NULL, '{}'::jsonb
  );

  RETURN jsonb_build_object('ok', true, 'status', 'SUBMITTED');
END;
$$;
REVOKE ALL ON FUNCTION public.provider_submit_onboarding() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_submit_onboarding() TO authenticated;
