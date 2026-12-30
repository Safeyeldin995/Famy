-- Admin service-request review needs catalog fields for provider price units (#1067).
CREATE OR REPLACE FUNCTION public.admin_get_provider_service_request(p_provider_service_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ps public.provider_services;
  v_provider public.providers;
  v_profile public.profiles;
  v_service public.services;
  v_category public.categories;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ps FROM public.provider_services WHERE id = p_provider_service_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Provider service not found.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_provider FROM public.providers WHERE id = v_ps.provider_id;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_provider.profile_id;
  SELECT * INTO v_service FROM public.services WHERE id = v_ps.service_id;
  SELECT * INTO v_category FROM public.categories WHERE id = v_service.category_id;

  RETURN jsonb_build_object(
    'provider_service', to_jsonb(v_ps),
    'provider', jsonb_build_object(
      'id', v_provider.id,
      'onboarding_status', v_provider.onboarding_status,
      'max_children_per_booking', v_provider.max_children_per_booking,
      'profile', jsonb_build_object('full_name', v_profile.full_name, 'phone', v_profile.phone)
    ),
    'service', jsonb_build_object(
      'id', v_service.id,
      'slug', v_service.slug,
      'name_en', v_service.name_en,
      'name_ar', v_service.name_ar,
      'category_slug', v_category.slug,
      'pricing_model', v_service.pricing_model,
      'duration_min', v_service.duration_min,
      'fixed_start_time', v_service.fixed_start_time,
      'minimum_price', v_service.minimum_price,
      'maximum_price', v_service.maximum_price,
      'provider_pricing_allowed', v_service.provider_pricing_allowed
    ),
    'teaching_capabilities', COALESCE((
      SELECT jsonb_agg(to_jsonb(tc) ORDER BY tc.created_at)
      FROM public.provider_teaching_capabilities tc
      WHERE tc.provider_id = v_ps.provider_id AND tc.service_id = v_ps.service_id
    ), '[]'::jsonb),
    'requirement_fulfillments', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'fulfillment', to_jsonb(prf),
          'requirement', to_jsonb(sr)
        ) ORDER BY sr.sort_order
      )
      FROM public.service_requirements sr
      LEFT JOIN public.provider_requirement_fulfillments prf
        ON prf.requirement_id = sr.id AND prf.provider_id = v_ps.provider_id
      WHERE sr.service_id = v_ps.service_id AND sr.is_active AND sr.required_for_provider_approval
    ), '[]'::jsonb),
    'age_group_capabilities', COALESCE((
      SELECT jsonb_agg(to_jsonb(c) ORDER BY c.age_group_code)
      FROM public.provider_age_group_capabilities c
      WHERE c.provider_id = v_ps.provider_id
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_provider_service_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_provider_service_request(uuid) TO authenticated;