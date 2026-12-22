-- 1. Admin «شهادات تحتاج مراجعة» badge and its list use the same rule, and certificates of
--    deleted accounts or rejected providers are in neither (journey h3). pending_services now
--    counts the providers its list shows (it was hard-coded 0).
--    Full CREATE OR REPLACE of the latest bodies (20261217180000_admin_queue_counts_match_lists.sql);
--    only the pending_certificates branches change. Grants kept.
-- 2. tg_validate_booking_service: a missing or invalid settings.billing commission now refuses the
--    booking with BOOKING_COMMISSION_SETTING_INVALID instead of saving NULL money fields.
--    Full body = the live definition (20261128130000 as patched in place up to
--    20261212200000_round7_wallet_cash_promo.sql; md5 of pg_get_functiondef matched Production
--    before this change). Only the commission block and one DECLARE line change.
-- 3. tg_validate_billing_settings: commission_percent and commission_percent_online are now
--    required (missing or null is refused, as are text, negative, over-50 or >2 decimals), with an
--    Arabic message, so an admin save can never leave bookings without a commission.
--    Full body from 20261123170000_online_sessions_phase1.sql; the 0-50 range is kept.

CREATE OR REPLACE FUNCTION public.admin_work_queue_counts()
 RETURNS TABLE(queue text, item_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cutoff timestamptz;
  v_sla_hours integer;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  SELECT s.completion_auto_from INTO v_cutoff
  FROM public.booking_expiry_settings() s;
  v_sla_hours := public.provider_review_sla_hours();

  RETURN QUERY
  SELECT 'new_applications'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NULL
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'resubmitted_applications'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NOT NULL
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'applications_over_sla'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL)
      AND COALESCE(p.resubmitted_at, p.submitted_at, p.created_at) < now() - (v_sla_hours || ' hours')::interval
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'new_service_requests'::text, count(*) FROM public.provider_services ps
    JOIN public.providers p ON p.id = ps.provider_id
    WHERE ps.status = 'pending' AND p.onboarding_status = 'APPROVED'
      AND ps.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'price_change_requests'::text, count(*) FROM public.provider_services ps
    WHERE ps.status = 'approved'
      AND (
        ps.pending_price_override IS NOT NULL
        OR ps.pending_online_price_override IS NOT NULL
      )
      AND ps.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  -- Same rule as admin_work_queue_provider_ids('pending_services'): providers with a pending
  -- service (the card opens that provider list; it was hard-coded 0 while the list had rows).
  SELECT 'pending_services'::text, count(DISTINCT ps.provider_id) FROM public.provider_services ps
    JOIN public.providers p ON p.id = ps.provider_id
    WHERE ps.status = 'pending' AND p.onboarding_status = 'APPROVED'
      AND ps.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'pending_teaching_groups'::text, count(*) FROM (
    SELECT 1 FROM public.provider_teaching_capabilities c
    JOIN public.providers p ON p.id = c.provider_id
    WHERE c.status = 'pending' AND p.onboarding_status = 'APPROVED'
      AND c.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
    GROUP BY c.provider_id
  ) groups_pending
  UNION ALL
  SELECT 'pending_documents'::text, count(*) FROM public.provider_documents d
    JOIN public.providers p ON p.id = d.provider_id
    WHERE d.status = 'pending' AND p.onboarding_status = 'APPROVED'
      AND d.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'pending_certificates'::text, count(DISTINCT pc.provider_id) FROM public.provider_certificates pc
    JOIN public.providers p ON p.id = pc.provider_id
    WHERE pc.status = 'pending'
      AND p.onboarding_status IS DISTINCT FROM 'REJECTED'
      AND p.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL)
      AND pc.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'documents_expiring_soon'::text, count(*) FROM public.provider_documents d
    WHERE d.status = 'approved'
      AND d.expires_at IS NOT NULL
      AND d.expires_at <= now() + interval '30 days'
      AND d.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'open_cases'::text,
    (SELECT count(*) FROM public.disputes d WHERE d.status IN ('open', 'info_requested'))
    + (SELECT count(*) FROM public.support_tickets s WHERE s.status IN ('open', 'pending'))
    + (SELECT count(*) FROM public.no_show_reports r WHERE r.status IN ('open', 'info_requested'))
  UNION ALL
  SELECT 'bookings_needing_action'::text,
    (SELECT count(*) FROM public.bookings b WHERE b.status IN ('disputed', 'no_show'))
  UNION ALL
  SELECT 'online_session_reviews'::text,
    (SELECT count(*) FROM public.online_session_admin_reviews rc WHERE rc.status = 'open')
  UNION ALL
  SELECT 'online_lesson_issue_reports'::text,
    (SELECT count(*) FROM public.online_lesson_issue_reports r WHERE r.status = 'open')
  UNION ALL
  SELECT 'ugc_reports'::text,
    (SELECT count(*) FROM public.ugc_reports u WHERE u.status = 'open')
  UNION ALL
  SELECT 'payments_pending_review'::text,
    COALESCE((public.admin_payment_queue_counts() ->> 'decisions_total')::bigint, 0)
  UNION ALL
  SELECT 'bookings_lifecycle_attention'::text, count(*) FROM public.bookings b
    WHERE
      (b.status = 'confirmed' AND b.end_at < now())
      OR (b.status = 'arrived' AND b.status_changed_at < now() - interval '30 minutes')
      OR (b.status = 'completion_requested'
          AND b.completion_requested_at IS NOT NULL
          AND b.completion_requested_at < v_cutoff
          AND b.completion_requested_at < now() - interval '12 hours')
      OR (b.status = 'in_progress' AND now() > b.start_at + (b.end_at - b.start_at) + interval '2 hours')
  UNION ALL
  SELECT 'pending_settlements'::text,
    (SELECT count(*) FROM public.provider_settlements s WHERE s.status = 'pending')
  UNION ALL
  SELECT 'providers_at_cash_limit'::text,
    (
      SELECT count(*)
      FROM public.providers p
      WHERE p.onboarding_status = 'APPROVED'
        AND public.provider_cash_debt_blocked(p.id)
        AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
    )
  UNION ALL
  SELECT 'elder_visit_reports_needs_doctor'::text,
    (SELECT count(*) FROM public.elder_visit_reports r
      WHERE r.general_condition = 'needs_doctor'
        AND r.created_at > now() - interval '30 days')
  UNION ALL
  SELECT 'tutors_missing_teaching_data'::text,
    (SELECT count(*) FROM public.admin_tutors_missing_teaching_data_ids());
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_work_queue_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_work_queue_counts() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_work_queue_provider_ids(p_queue text)
 RETURNS TABLE(provider_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_queue = 'new_applications' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NULL
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'resubmitted_applications' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NOT NULL
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'applications_over_sla' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL)
        AND COALESCE(p.resubmitted_at, p.submitted_at, p.created_at)
          < now() - (public.provider_review_sla_hours() || ' hours')::interval
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue IN ('new_service_requests', 'pending_services') THEN
    RETURN QUERY SELECT DISTINCT ps.provider_id FROM public.provider_services ps
      JOIN public.providers p ON p.id = ps.provider_id
      WHERE ps.status = 'pending' AND p.onboarding_status = 'APPROVED'
        AND ps.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'price_change_requests' THEN
    RETURN QUERY SELECT DISTINCT ps.provider_id FROM public.provider_services ps
      WHERE ps.status = 'approved'
        AND (ps.pending_price_override IS NOT NULL OR ps.pending_online_price_override IS NOT NULL)
        AND ps.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_teaching_groups' THEN
    RETURN QUERY SELECT DISTINCT c.provider_id FROM public.provider_teaching_capabilities c
      JOIN public.providers p ON p.id = c.provider_id
      WHERE c.status = 'pending' AND p.onboarding_status = 'APPROVED'
        AND c.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_documents' THEN
    RETURN QUERY SELECT DISTINCT d.provider_id FROM public.provider_documents d
      JOIN public.providers p ON p.id = d.provider_id
      WHERE d.status = 'pending' AND p.onboarding_status = 'APPROVED'
        AND d.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_certificates' THEN
    RETURN QUERY SELECT DISTINCT pc.provider_id FROM public.provider_certificates pc
      JOIN public.providers p ON p.id = pc.provider_id
      WHERE pc.status = 'pending'
        AND p.onboarding_status IS DISTINCT FROM 'REJECTED'
        AND p.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL)
        AND pc.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'documents_expiring_soon' THEN
    RETURN QUERY SELECT DISTINCT d.provider_id FROM public.provider_documents d
      WHERE d.status = 'approved'
        AND d.expires_at IS NOT NULL
        AND d.expires_at <= now() + interval '30 days'
        AND d.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'tutors_missing_teaching_data' THEN
    RETURN QUERY SELECT m.provider_id FROM public.admin_tutors_missing_teaching_data_ids() m;
  ELSE
    RAISE EXCEPTION 'Unknown provider work queue.' USING ERRCODE = '23514';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_work_queue_provider_ids(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_work_queue_provider_ids(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tg_validate_booking_service()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_addr RECORD;
  v_zone RECORD;
  v_service RECORD;
  v_ps RECORD;
  v_provider_hourly_rate numeric(10,2);
  v_provider_offering_mode text;
  v_rate numeric(10,2);
  v_hours numeric;
  v_expected_subtotal numeric(10,2);
  v_req RECORD;
  v_selection jsonb;
  v_extras_total numeric(10,2) := 0;
  v_promo RECORD;
  v_discount numeric(10,2);
  v_used_by_customer int;
  v_billing jsonb;
  v_platform_fee numeric(10,2);
  v_vat_percent numeric;
  v_vat numeric(10,2);
  v_travel_fee numeric(10,2);
  v_expected_total numeric(10,2);
  v_fm RECORD;
  v_rpc_insert boolean :=
    current_setting('app.create_booking_in_progress', true) = 'on';
  v_commission_percent numeric(5,2);
  v_commission_base numeric(10,2);
  v_commission_text text;
  v_category_slug text;
  v_category_online_allowed boolean;
  v_tut RECORD;
BEGIN
  IF NEW.service_mode NOT IN ('in_person', 'online') THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid service mode.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_service
  FROM public.services
  WHERE id = NEW.service_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION
      'BOOKING_SERVICE_UNAVAILABLE: Selected service is not currently available.'
      USING ERRCODE = '23514';
  END IF;

  SELECT c.slug, c.online_allowed
    INTO v_category_slug, v_category_online_allowed
  FROM public.categories c
  WHERE c.id = v_service.category_id;

  SELECT * INTO v_ps
  FROM public.provider_services
  WHERE provider_id = NEW.provider_id
    AND service_id = NEW.service_id
    AND status = 'approved';
  IF NOT FOUND THEN
    RAISE EXCEPTION
      'BOOKING_PROVIDER_INELIGIBLE: This provider is not approved to offer the selected service.'
      USING ERRCODE = '23514';
  END IF;

  SELECT p.hourly_rate, p.offering_mode
    INTO v_provider_hourly_rate, v_provider_offering_mode
  FROM public.providers p
  WHERE p.id = NEW.provider_id;

  IF NEW.service_mode = 'online' THEN
    IF NOT v_service.online_allowed
       OR NOT COALESCE(v_category_online_allowed, false) THEN
      RAISE EXCEPTION
        'BOOKING_PROVIDER_INELIGIBLE: This service is not enabled for online sessions.'
        USING ERRCODE = '23514';
    END IF;
    IF v_provider_offering_mode NOT IN ('online', 'both') THEN
      RAISE EXCEPTION
        'BOOKING_PROVIDER_INELIGIBLE: This provider does not offer online sessions.'
        USING ERRCODE = '23514';
    END IF;
    NEW.address_id := NULL;
  ELSE
    IF v_provider_offering_mode NOT IN ('in_person', 'both') THEN
      RAISE EXCEPTION
        'BOOKING_PROVIDER_INELIGIBLE: This provider does not offer in-person sessions.'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.address_id IS NULL THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_BOOKING_REQUEST: A saved address with a valid location is required to book.'
        USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_addr
    FROM public.addresses
    WHERE id = NEW.address_id;
    IF NOT FOUND OR v_addr.lat IS NULL OR v_addr.lng IS NULL THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_BOOKING_REQUEST: Selected address has no valid location coordinates.'
        USING ERRCODE = '23514';
    END IF;

    IF v_addr.user_id IS DISTINCT FROM NEW.customer_id THEN
      RAISE EXCEPTION
        'BOOKING_UNAUTHORIZED: Address does not belong to this customer.'
        USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.zones z
      WHERE z.is_active
        AND (
          (
            z.boundary_type = 'polygon'
            AND public.point_in_polygon(v_addr.lat, v_addr.lng, z.polygon)
          )
          OR (
            z.boundary_type = 'circle'
            AND 6371 * acos(LEAST(1, GREATEST(-1,
              cos(radians(v_addr.lat)) * cos(radians(z.center_lat))
                * cos(radians(z.center_lng) - radians(v_addr.lng))
              + sin(radians(v_addr.lat)) * sin(radians(z.center_lat))
            ))) <= z.radius_km
          )
        )
    ) THEN
      RAISE EXCEPTION
        'BOOKING_ADDRESS_OUTSIDE_ZONE: This area is not currently served.'
        USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.zones z
      JOIN public.zone_services zs
        ON zs.zone_id = z.id AND zs.service_id = NEW.service_id
      JOIN public.zone_providers zp
        ON zp.zone_id = z.id AND zp.provider_id = NEW.provider_id
      WHERE z.is_active
        AND (
          (
            z.boundary_type = 'polygon'
            AND public.point_in_polygon(v_addr.lat, v_addr.lng, z.polygon)
          )
          OR (
            z.boundary_type = 'circle'
            AND 6371 * acos(LEAST(1, GREATEST(-1,
              cos(radians(v_addr.lat)) * cos(radians(z.center_lat))
                * cos(radians(z.center_lng) - radians(v_addr.lng))
              + sin(radians(v_addr.lat)) * sin(radians(z.center_lat))
            ))) <= z.radius_km
          )
        )
    ) THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.zones z
        JOIN public.zone_services zs
          ON zs.zone_id = z.id AND zs.service_id = NEW.service_id
        WHERE z.is_active
          AND (
            (
              z.boundary_type = 'polygon'
              AND public.point_in_polygon(v_addr.lat, v_addr.lng, z.polygon)
            )
            OR (
              z.boundary_type = 'circle'
              AND 6371 * acos(LEAST(1, GREATEST(-1,
                cos(radians(v_addr.lat)) * cos(radians(z.center_lat))
                  * cos(radians(z.center_lng) - radians(v_addr.lng))
                + sin(radians(v_addr.lat)) * sin(radians(z.center_lat))
              ))) <= z.radius_km
            )
          )
      ) THEN
        RAISE EXCEPTION
          'BOOKING_ADDRESS_OUTSIDE_ZONE: The selected service is not offered in this area.'
          USING ERRCODE = '23514';
      END IF;
      RAISE EXCEPTION
        'BOOKING_PROVIDER_INELIGIBLE: This provider does not serve the selected area.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.family_member_id IS NOT NULL THEN
    SELECT * INTO v_fm
    FROM public.family_members
    WHERE id = NEW.family_member_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_BOOKING_REQUEST: Selected family member was not found.'
        USING ERRCODE = '23514';
    END IF;
    IF v_fm.customer_id IS DISTINCT FROM NEW.customer_id THEN
      RAISE EXCEPTION
        'BOOKING_UNAUTHORIZED: Selected family member does not belong to this customer.'
        USING ERRCODE = '42501';
    END IF;
    IF NOT v_fm.is_active THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_BOOKING_REQUEST: Selected family member is no longer active.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  PERFORM public.assert_babysitting_booking_eligible(
    NEW.provider_id,
    NEW.service_id,
    NEW.customer_id,
    NEW.family_member_id,
    NEW.start_at
  );

  IF v_category_slug IN ('tutoring', 'quran', 'music', 'languages') THEN
    SELECT * INTO v_tut
    FROM public.assert_tutoring_capability(
      NEW.provider_id,
      NEW.service_id,
      NEW.teaching_capability_id,
      NEW.teaching_subject_code,
      NEW.teaching_curriculum_code,
      NEW.teaching_level_code,
      NEW.start_at,
      NEW.end_at
    );

    IF NEW.service_mode = 'online' THEN
      SELECT COALESCE(cap.online_session_price, cap.session_price::numeric)
        INTO v_expected_subtotal
      FROM public.provider_teaching_capabilities cap
      WHERE cap.id = v_tut.capability_id;

      IF v_expected_subtotal IS NULL
         OR v_expected_subtotal <= 0
         OR (
           (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).min_price IS NOT NULL
           AND v_expected_subtotal < (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).min_price
         )
         OR (
           (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).max_price IS NOT NULL
           AND v_expected_subtotal > (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).max_price
         ) THEN
        RAISE EXCEPTION
          'BOOKING_PROVIDER_INELIGIBLE: Online tutoring price no longer meets pricing rules.'
          USING ERRCODE = '23514';
      END IF;
    ELSE
      v_expected_subtotal := v_tut.session_price;
    END IF;

    NEW.teaching_capability_id := v_tut.capability_id;
    NEW.teaching_subject_code := v_tut.subject_code;
    NEW.teaching_subject_name_en := v_tut.subject_name_en;
    NEW.teaching_subject_name_ar := v_tut.subject_name_ar;
    NEW.teaching_curriculum_code := v_tut.curriculum_code;
    NEW.teaching_curriculum_name_en := v_tut.curriculum_name_en;
    NEW.teaching_curriculum_name_ar := v_tut.curriculum_name_ar;
    NEW.teaching_level_code := v_tut.level_code;
    NEW.teaching_level_name_en := v_tut.level_name_en;
    NEW.teaching_level_name_ar := v_tut.level_name_ar;
    NEW.session_duration_min := v_tut.session_duration_min;
  ELSE
    v_rate := CASE
      WHEN NEW.service_mode = 'online'
        THEN COALESCE(
          v_ps.online_price_override,
          v_ps.price_override
        )
      ELSE COALESCE(v_ps.price_override, v_provider_hourly_rate)
    END;

    IF (
      (
        NEW.service_mode = 'online'
        AND COALESCE(v_ps.online_price_override, v_ps.price_override) IS NOT NULL
      )
      OR (
        NEW.service_mode = 'in_person'
        AND v_ps.price_override IS NOT NULL
      )
    ) AND NOT v_service.provider_pricing_allowed THEN
      RAISE EXCEPTION
        'BOOKING_PROVIDER_INELIGIBLE: Provider price no longer meets pricing rules.'
        USING ERRCODE = '23514';
    END IF;

    IF v_rate IS NULL
       OR v_rate <= 0
       OR (
         (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).min_price IS NOT NULL
         AND v_rate < (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).min_price
       )
       OR (
         (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).max_price IS NOT NULL
         AND v_rate > (public.provider_price_bounds(NEW.provider_id, NEW.service_id)).max_price
       ) THEN
      RAISE EXCEPTION
        'BOOKING_PROVIDER_INELIGIBLE: Provider price no longer meets pricing rules.'
        USING ERRCODE = '23514';
    END IF;

    IF v_service.pricing_model = 'hourly' THEN
      v_hours := EXTRACT(EPOCH FROM (NEW.end_at - NEW.start_at)) / 3600.0;
      v_expected_subtotal := ROUND(v_rate * v_hours, 2);
    ELSE
      v_expected_subtotal := v_rate;
    END IF;
  END IF;

  -- Babysitting: extra hourly price for each child after the first, read
  -- from the sitter's row and kept on the booking.
  IF v_category_slug = 'babysitting' THEN
    NEW.child_count := GREATEST(COALESCE(NEW.child_count, 1), 1);
    NEW.extra_child_price_per_hour := COALESCE((
      SELECT p.babysitting_extra_child_price FROM public.providers p WHERE p.id = NEW.provider_id
    ), 0);
    IF NEW.child_count > 1 AND NEW.extra_child_price_per_hour > COALESCE((
      SELECT s_cap.maximum_price FROM public.services s_cap WHERE s_cap.slug = 'hourly-babysitting'
    ), NEW.extra_child_price_per_hour) THEN
      RAISE EXCEPTION 'BOOKING_PROVIDER_INELIGIBLE: Extra child price no longer meets pricing rules.'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.child_count > 1 THEN
      v_expected_subtotal := v_expected_subtotal + ROUND(
        NEW.extra_child_price_per_hour * (NEW.child_count - 1)
          * (EXTRACT(EPOCH FROM (NEW.end_at - NEW.start_at)) / 3600.0),
        2
      );
    END IF;
  ELSIF v_category_slug <> 'elderly-care' THEN
    NEW.child_count := 1;
    NEW.extra_child_price_per_hour := 0;
    NEW.babysitting_details := NULL;
  END IF;

  -- elder_care_tg_validate_scope
  IF v_category_slug IS DISTINCT FROM 'elderly-care' THEN
    NEW.caregiver_gender_preference := NULL;
    NEW.elder_care_details := NULL;
  END IF;

  IF NOT v_rpc_insert
     AND ABS(NEW.price_subtotal - v_expected_subtotal) > 0.01 THEN
    RAISE EXCEPTION
      'BOOKING_INVALID_BOOKING_REQUEST: Booking price does not match the current service price.'
      USING ERRCODE = '23514';
  END IF;

  FOR v_req IN
    SELECT *
    FROM public.service_requirements
    WHERE service_id = NEW.service_id
      AND is_active
      AND required_during_booking
  LOOP
    IF v_req.fulfillment_mode = 'provider' THEN
      v_extras_total := v_extras_total + v_req.provider_extra_fee;
    ELSIF v_req.fulfillment_mode = 'either' THEN
      SELECT elem INTO v_selection
      FROM jsonb_array_elements(
        COALESCE(NEW.requirement_selections, '[]'::jsonb)
      ) elem
      WHERE (elem->>'requirement_id')::uuid = v_req.id
      LIMIT 1;

      IF v_selection IS NULL
         OR (v_selection->>'chosen_by') NOT IN ('customer', 'provider') THEN
        RAISE EXCEPTION
          'BOOKING_INVALID_BOOKING_REQUEST: A choice is required for: %',
          v_req.name_en
          USING ERRCODE = '23514';
      END IF;
      IF v_selection->>'chosen_by' = 'provider' THEN
        v_extras_total := v_extras_total + v_req.provider_extra_fee;
      END IF;
    END IF;
  END LOOP;

  IF v_service.maximum_extras_total IS NOT NULL
     AND v_extras_total > v_service.maximum_extras_total THEN
    RAISE EXCEPTION
      'BOOKING_INVALID_BOOKING_REQUEST: Selected extras exceed the maximum allowed.'
      USING ERRCODE = '23514';
  END IF;

  SELECT value INTO v_billing
  FROM public.settings
  WHERE key = 'billing';

  v_platform_fee := COALESCE((v_billing->>'platform_fee')::numeric, 25);
  v_vat_percent := COALESCE((v_billing->>'vat_percent')::numeric, 14);
  v_vat := ROUND(v_expected_subtotal * v_vat_percent / 100.0);

  IF NEW.service_mode = 'online' THEN
    v_travel_fee := 0;
  ELSE
    SELECT * INTO v_zone
    FROM public.resolve_zone(v_addr.lat, v_addr.lng);
    v_travel_fee := COALESCE(v_zone.travel_fee, 0);
  END IF;

  IF NEW.promo_code_id IS NULL THEN
    v_discount := 0;
    IF NOT v_rpc_insert AND NEW.price_discount IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: A discount requires a valid promo code.'
        USING ERRCODE = '23514';
    END IF;
    NEW.promo_code := NULL;
    NEW.promo_discount_type := NULL;
    NEW.promo_discount_value := NULL;
    NEW.promo_description_en := NULL;
    NEW.promo_description_ar := NULL;
  ELSE
    SELECT * INTO v_promo
    FROM public.promo_codes
    WHERE id = NEW.promo_code_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: Selected promo code no longer exists.'
        USING ERRCODE = '23514';
    END IF;
    IF NOT v_promo.is_active THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: This promo code is no longer active.'
        USING ERRCODE = '23514';
    END IF;
    IF v_promo.starts_at IS NOT NULL AND now() < v_promo.starts_at THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: This promo code is not active yet.'
        USING ERRCODE = '23514';
    END IF;
    IF v_promo.expires_at IS NOT NULL AND now() > v_promo.expires_at THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: This promo code has expired.'
        USING ERRCODE = '23514';
    END IF;
    IF v_promo.total_usage_limit IS NOT NULL
       AND v_promo.usage_count >= v_promo.total_usage_limit THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: This promo code has reached its usage limit.'
        USING ERRCODE = '23514';
    END IF;
    IF v_expected_subtotal < v_promo.minimum_booking_amount THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: Booking does not meet promo minimum amount.'
        USING ERRCODE = '23514';
    END IF;
    IF v_promo.usage_limit_per_customer IS NOT NULL THEN
      SELECT count(*) INTO v_used_by_customer
      FROM public.promo_code_redemptions
      WHERE promo_code_id = v_promo.id
        AND customer_id = NEW.customer_id;

      IF v_used_by_customer >= v_promo.usage_limit_per_customer THEN
        RAISE EXCEPTION
          'BOOKING_INVALID_PROMO: Promo customer usage limit reached.'
          USING ERRCODE = '23514';
      END IF;
    END IF;
    IF v_promo.first_booking_only
       AND public.promo_customer_has_prior_booking(NEW.customer_id) THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: Promo is first-booking only.'
        USING ERRCODE = '23514';
    END IF;
    IF v_promo.applicable_scope = 'services' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.promo_code_services
        WHERE promo_code_id = v_promo.id
          AND service_id = NEW.service_id
      ) THEN
        RAISE EXCEPTION
          'BOOKING_INVALID_PROMO: Promo does not apply to this service.'
          USING ERRCODE = '23514';
      END IF;
    ELSIF v_promo.applicable_scope = 'categories' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.promo_code_categories
        WHERE promo_code_id = v_promo.id
          AND category_id = v_service.category_id
      ) THEN
        RAISE EXCEPTION
          'BOOKING_INVALID_PROMO: Promo does not apply to this service.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    v_discount := CASE v_promo.discount_type
      WHEN 'fixed' THEN v_promo.discount_value
      ELSE ROUND(
        v_expected_subtotal * v_promo.discount_value / 100.0,
        2
      )
    END;
    IF v_promo.maximum_discount IS NOT NULL THEN
      v_discount := LEAST(v_discount, v_promo.maximum_discount);
    END IF;
    v_discount := GREATEST(LEAST(v_discount, v_expected_subtotal), 0);

    IF NOT v_rpc_insert
       AND ABS(NEW.price_discount - v_discount) > 0.01 THEN
      RAISE EXCEPTION
        'BOOKING_INVALID_PROMO: Promo discount does not match current terms.'
        USING ERRCODE = '23514';
    END IF;

    UPDATE public.promo_codes
    SET usage_count = usage_count + 1
    WHERE id = v_promo.id;

    NEW.promo_code := v_promo.code;
    NEW.promo_discount_type := v_promo.discount_type;
    NEW.promo_discount_value := v_promo.discount_value;
    NEW.promo_description_en := v_promo.description_en;
    NEW.promo_description_ar := v_promo.description_ar;
  END IF;

  v_expected_total := GREATEST(
    v_expected_subtotal
      + v_platform_fee
      + v_vat
      + v_extras_total
      + v_travel_fee
      - v_discount,
    0
  );

  IF v_rpc_insert THEN
    NEW.price_subtotal := v_expected_subtotal;
    NEW.price_discount := v_discount;
    NEW.price_total := v_expected_total;
  ELSIF ABS(NEW.price_total - v_expected_total) > 0.01 THEN
    RAISE EXCEPTION
      'BOOKING_INVALID_BOOKING_REQUEST: Booking total does not match current price components.'
      USING ERRCODE = '23514';
  END IF;

  NEW.price_platform_fee := v_platform_fee;
  NEW.price_vat := v_vat;
  NEW.price_extras_total := v_extras_total;
  NEW.price_travel_fee := v_travel_fee;

  -- Every booking stores its money fields. A missing or invalid commission setting refuses
  -- the booking (no silent NULL commission / NULL provider net, no silent default).
  v_commission_text := CASE
    WHEN NEW.service_mode = 'online' THEN COALESCE(
      NULLIF(btrim(v_billing->>'commission_percent_online'), ''),
      NULLIF(btrim(v_billing->>'commission_percent'), '')
    )
    ELSE NULLIF(btrim(v_billing->>'commission_percent'), '')
  END;

  -- Checked by value, not spelling: JSONB keeps trailing zeros (12.500 is a valid 12.5).
  IF v_commission_text IS NULL
     OR v_commission_text !~ '^[0-9]{1,3}(\.[0-9]+)?$'
     OR v_commission_text::numeric > 100
     OR v_commission_text::numeric <> round(v_commission_text::numeric, 2) THEN
    RAISE EXCEPTION
      'BOOKING_COMMISSION_SETTING_INVALID: The platform commission setting is missing or invalid.'
      USING ERRCODE = '55000';
  END IF;

  v_commission_percent := v_commission_text::numeric;
  v_commission_base := v_expected_subtotal + v_extras_total;
  NEW.price_commission_percent := v_commission_percent;
  NEW.price_commission_amount :=
    ROUND(v_commission_base * v_commission_percent / 100.0, 2);
  NEW.price_provider_net :=
    v_commission_base + v_travel_fee - NEW.price_commission_amount;

  BEGIN
    PERFORM public.check_booking_slot(
      NEW.provider_id, NEW.start_at, NEW.end_at, NULL, NEW.service_id
    ); -- check_booking_slot_slot_service_id
  EXCEPTION
    WHEN OTHERS THEN
      RAISE EXCEPTION
        'BOOKING_SLOT_UNAVAILABLE: That time slot is no longer available.'
        USING ERRCODE = '23514';
  END;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.tg_validate_booking_service() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tg_validate_billing_settings()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_key text;
  v_raw jsonb;
  v_percent numeric;
BEGIN
  IF NEW.key IS DISTINCT FROM 'billing' THEN
    RETURN NEW;
  END IF;

  FOREACH v_key IN ARRAY ARRAY['commission_percent', 'commission_percent_online'] LOOP
    v_raw := NEW.value->v_key;

    -- Required: every new booking stores its commission (tg_validate_booking_service).
    IF v_raw IS NULL OR v_raw = 'null'::jsonb OR jsonb_typeof(v_raw) IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION
        'BILLING_INVALID_COMMISSION: يجب تحديد نسبة العمولة للحجوزات في البيت والأونلاين، رقم من 0 إلى 50 بحد أقصى رقمين بعد العلامة العشرية'
        USING ERRCODE = '23514';
    END IF;

    BEGIN
      v_percent := (NEW.value->>v_key)::numeric;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE EXCEPTION
          'BILLING_INVALID_COMMISSION: يجب تحديد نسبة العمولة للحجوزات في البيت والأونلاين، رقم من 0 إلى 50 بحد أقصى رقمين بعد العلامة العشرية'
          USING ERRCODE = '23514';
    END;

    IF v_percent < 0 OR v_percent > 50 OR v_percent <> round(v_percent, 2) THEN
      RAISE EXCEPTION
        'BILLING_INVALID_COMMISSION: يجب تحديد نسبة العمولة للحجوزات في البيت والأونلاين، رقم من 0 إلى 50 بحد أقصى رقمين بعد العلامة العشرية'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_validate_billing_settings()
  FROM PUBLIC, anon, authenticated;
