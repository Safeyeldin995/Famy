-- Issue #894, section C: one requirement list for submit and for approval.
--
-- Product Owner decisions (2026-12-14):
--   * Full address and area are not required for approval. Location is work
--     zones (in person) or governorate (online). The columns are kept.
--   * Nursing documents are required only when care_type = 'nurse'.
--
-- provider_onboarding_submittable: redefined from its latest definition
--   (20261128130000_quran_music_categories.sql, plus the dynamic patch in
--   20261129170000_languages_category_music_in_person.sql that added
--   'languages' to the teaching category list). Adds: governorate when the
--   provider works online ('online' or 'both'), and nursing documents when
--   care_type = 'nurse'. Every other rule, the grant and search_path are
--   unchanged.
--
--   NOT added here, on purpose: profile photo and birth date. The current web
--   and mobile apply flows (src/lib/provider/applyReadiness.ts,
--   mobile/src/app/(provider)/pro-apply.tsx) do not collect them; they are
--   asked after submit, in setup. Requiring them at submit would block every
--   applicant on the current mobile build. They stay approval-only until the
--   apply flow collects them and that mobile build has shipped.
--
-- provider_onboarding_completion: redefined from its latest definition
--   (20261213150000_optional_references_experience.sql). Removes area and
--   full_address. Governorate is required only when the provider works
--   online; zones stay required when the provider works in person. Adds the
--   same service price check as submit and nursing documents when
--   care_type = 'nurse'. Approval only: a provider with an elder-care service
--   must have care_type set (elder_care_type_required); submit does not ask
--   it because the apply flow does not collect it. Kept (approval-only, data validity or category
--   rules): photo, birth date, babysitting details, negative years and
--   duplicate reference phones. Grant and search_path unchanged.
--
-- Error keys: governorate_required is under 'location' and nursing documents
-- under 'nursing', so they never overwrite zone_required ('coverage') or
-- national_id_required ('documents').
--
-- No data is changed. Providers in SUBMITTED or UNDER_REVIEW keep their
-- status; no backfill runs. Safe to re-run (CREATE OR REPLACE, REVOKE/GRANT).

CREATE OR REPLACE FUNCTION public.provider_onboarding_submittable(p_provider_id uuid)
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
  v_errors jsonb := '{}'::jsonb;
  v_complete boolean := true;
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
    v_complete := false;
  END IF;
  IF v_profile.phone IS NULL OR btrim(v_profile.phone) = '' THEN
    v_errors := v_errors || jsonb_build_object('personal', 'phone_required');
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
    v_complete := false;
  END IF;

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
        OR (s.minimum_price IS NOT NULL AND eff.price < s.minimum_price)
        OR (s.maximum_price IS NOT NULL AND eff.price > s.maximum_price)
      )
  ) THEN
    v_errors :=
      v_errors || jsonb_build_object('services', 'provider_price_invalid');
    v_complete := false;
  END IF;

  SELECT count(*) INTO v_zone_count
  FROM public.zone_providers zp
  JOIN public.zones z ON z.id = zp.zone_id
  WHERE zp.provider_id = p_provider_id AND z.is_active;

  IF v_provider.offering_mode <> 'online' AND v_zone_count < 1 THEN
    v_errors := v_errors || jsonb_build_object('coverage', 'zone_required');
    v_complete := false;
  END IF;

  -- Online work: the governorate is the location. Either store counts
  -- (set_my_governorate writes providers.governorate; setup writes details).
  IF v_provider.offering_mode IN ('online', 'both')
     AND NULLIF(btrim(v_details.governorate), '') IS NULL
     AND NULLIF(btrim(v_provider.governorate), '') IS NULL THEN
    v_errors :=
      v_errors || jsonb_build_object('location', 'governorate_required');
    v_complete := false;
  END IF;

  IF v_provider.care_type = 'nurse'::public.provider_care_type AND (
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
    v_errors :=
      v_errors || jsonb_build_object('nursing', 'nursing_documents_required');
    v_complete := false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.type = 'id_card_front'
  ) THEN
    v_errors :=
      v_errors || jsonb_build_object('documents', 'national_id_required');
    v_complete := false;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.type = 'id_card_back'
  ) THEN
    v_errors :=
      v_errors || jsonb_build_object('documents', 'national_id_required');
    v_complete := false;
  END IF;

  IF v_details.accuracy_confirmed_at IS NULL THEN
    v_errors :=
      v_errors || jsonb_build_object(
        'review', 'accuracy_confirmation_required'
      );
    v_complete := false;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'complete', v_complete,
    'errors', v_errors
  );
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
DECLARE
  v_provider public.providers;
  v_profile public.profiles;
  v_details public.provider_onboarding_details;
  v_service_count int;
  v_zone_count int;
  v_babysitting boolean;
  v_errors jsonb := '{}'::jsonb;
  v_complete boolean := true;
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
    v_complete := false;
  END IF;
  IF v_profile.phone IS NULL OR btrim(v_profile.phone) = '' THEN
    v_errors := v_errors || jsonb_build_object('personal', 'phone_required');
    v_complete := false;
  END IF;
  -- Area and full address are no longer required (Issue #894).
  IF v_details.provider_id IS NULL OR v_details.date_of_birth IS NULL THEN
    v_errors :=
      v_errors || jsonb_build_object('personal', 'personal_details_incomplete');
    v_complete := false;
  END IF;
  IF v_profile.avatar_url IS NULL OR btrim(v_profile.avatar_url) = '' THEN
    v_errors :=
      v_errors || jsonb_build_object('personal', 'profile_photo_required');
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
        OR (s.minimum_price IS NOT NULL AND eff.price < s.minimum_price)
        OR (s.maximum_price IS NOT NULL AND eff.price > s.maximum_price)
      )
  ) THEN
    v_errors :=
      v_errors || jsonb_build_object('services', 'provider_price_invalid');
    v_complete := false;
  END IF;

  -- Experience (bio and years) is optional; only reject an invalid value.
  IF COALESCE(v_provider.years_experience, 0) < 0 THEN
    v_errors :=
      v_errors || jsonb_build_object('experience', 'experience_incomplete');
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
    v_errors :=
      v_errors || jsonb_build_object(
        'experience', 'babysitting_details_required'
      );
    v_complete := false;
  END IF;

  SELECT count(*) INTO v_zone_count
  FROM public.zone_providers zp
  JOIN public.zones z ON z.id = zp.zone_id
  WHERE zp.provider_id = p_provider_id AND z.is_active;

  IF v_provider.offering_mode <> 'online' AND v_zone_count < 1 THEN
    v_errors := v_errors || jsonb_build_object('coverage', 'zone_required');
    v_complete := false;
  END IF;

  -- Online work: the governorate is the location. Either store counts
  -- (set_my_governorate writes providers.governorate; setup writes details).
  IF v_provider.offering_mode IN ('online', 'both')
     AND NULLIF(btrim(v_details.governorate), '') IS NULL
     AND NULLIF(btrim(v_provider.governorate), '') IS NULL THEN
    v_errors :=
      v_errors || jsonb_build_object('location', 'governorate_required');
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
    v_errors :=
      v_errors || jsonb_build_object(
        'references', 'duplicate_reference_phones'
      );
    v_complete := false;
  END IF;

  -- Approval only: an elder-care provider must have chosen nurse or companion
  -- (set in setup through provider_set_elder_care_terms, not in apply), so a
  -- NULL care_type cannot skip the nursing documents rule below.
  IF v_provider.care_type IS NULL AND EXISTS (
    SELECT 1
    FROM public.provider_services ps
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    WHERE ps.provider_id = p_provider_id
      AND c.slug = 'elderly-care'
  ) THEN
    v_errors :=
      v_errors || jsonb_build_object('elder_care', 'elder_care_type_required');
    v_complete := false;
  END IF;

  IF v_provider.care_type = 'nurse'::public.provider_care_type AND (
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
    v_errors :=
      v_errors || jsonb_build_object('nursing', 'nursing_documents_required');
    v_complete := false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.type = 'id_card_front'
  ) THEN
    v_errors :=
      v_errors || jsonb_build_object('documents', 'national_id_required');
    v_complete := false;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.type = 'id_card_back'
  ) THEN
    v_errors :=
      v_errors || jsonb_build_object('documents', 'national_id_required');
    v_complete := false;
  END IF;

  IF v_details.accuracy_confirmed_at IS NULL THEN
    v_errors :=
      v_errors || jsonb_build_object(
        'review', 'accuracy_confirmation_required'
      );
    v_complete := false;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'complete', v_complete,
    'errors', v_errors
  );
END;
$$;

REVOKE ALL ON FUNCTION public.provider_onboarding_completion(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_onboarding_completion(uuid)
  TO authenticated;
