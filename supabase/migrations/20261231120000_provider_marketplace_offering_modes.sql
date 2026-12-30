-- #1081: provider_marketplace_eligibility must evaluate every mode in providers.offering_mode
-- (online, in_person, both), not default in_person only.

DROP FUNCTION IF EXISTS public.provider_marketplace_eligibility(uuid, uuid, uuid);

CREATE FUNCTION public.provider_marketplace_eligibility(
  p_provider_id uuid,
  p_service_id uuid DEFAULT NULL,
  p_address_id uuid DEFAULT NULL
)
RETURNS TABLE (
  provider_id uuid, service_id uuid, service_name_en text, service_name_ar text,
  identity_valid boolean, account_active boolean, verified boolean,
  service_approved boolean, service_active boolean, effective_price numeric,
  minimum_price numeric, maximum_price numeric, price_valid boolean,
  requirements_complete boolean, evidence_approved boolean, zone_covered boolean,
  address_covered boolean, availability_valid boolean, operational_clear boolean,
  is_eligible boolean, failure_reasons text[],
  service_mode text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_offering text;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.has_role(auth.uid(), 'admin') OR EXISTS (
      SELECT 1 FROM public.providers p
      WHERE p.id = p_provider_id AND p.profile_id = auth.uid() AND public.has_role(auth.uid(), 'provider')
    )
  ) THEN
    RAISE EXCEPTION 'Admin or owning Provider required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(NULLIF(btrim(p.offering_mode), ''), 'in_person')
    INTO v_offering
  FROM public.providers p
  WHERE p.id = p_provider_id;

  IF v_offering IS NULL THEN
    RETURN;
  END IF;

  IF v_offering IN ('online', 'both') THEN
    RETURN QUERY
    SELECT e.*, 'online'::text AS service_mode
    FROM public.marketplace_eligibility_internal(
      p_provider_id, p_service_id, p_address_id, 'online'
    ) e;
  END IF;

  IF v_offering IN ('in_person', 'both') THEN
    RETURN QUERY
    SELECT e.*, 'in_person'::text AS service_mode
    FROM public.marketplace_eligibility_internal(
      p_provider_id, p_service_id, p_address_id, 'in_person'
    ) e;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.provider_marketplace_eligibility(uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_marketplace_eligibility(uuid,uuid,uuid) TO authenticated;

-- Rollback (re-run manually if needed):
-- DROP FUNCTION IF EXISTS public.provider_marketplace_eligibility(uuid, uuid, uuid);
-- Then restore the body from 20260719020000_patch2_identity_marketplace.sql (single in_person check, no service_mode).