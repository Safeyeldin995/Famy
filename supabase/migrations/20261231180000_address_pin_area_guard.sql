-- #1098: refuse saving an address when the map pin is outside the chosen service area.
-- Uses the same resolve_zone() rule as marketplace search and booking inserts.

CREATE OR REPLACE FUNCTION public.tg_validate_address_pin_area()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_area text;
  v_zone_id uuid;
  v_zone_name text;
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  v_area := btrim(COALESCE(NEW.area, ''));
  IF v_area = '' OR NEW.lat IS NULL OR NEW.lng IS NULL THEN
    RETURN NEW;
  END IF;

  -- Legacy rows may have a wrong pin; allow label or floor edits without re-checking.
  IF TG_OP = 'UPDATE'
     AND NEW.area IS NOT DISTINCT FROM OLD.area
     AND NEW.lat IS NOT DISTINCT FROM OLD.lat
     AND NEW.lng IS NOT DISTINCT FROM OLD.lng THEN
    RETURN NEW;
  END IF;

  SELECT zone_id, name_en INTO v_zone_id, v_zone_name
  FROM public.resolve_zone(NEW.lat, NEW.lng)
  LIMIT 1;

  IF v_zone_id IS NULL OR lower(v_zone_name) IS DISTINCT FROM lower(v_area) THEN
    RAISE EXCEPTION
      'ADDRESS_PIN_OUTSIDE_CHOSEN_AREA: The map pin is outside the chosen service area.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_validate_address_pin_area() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_address_pin_area ON public.addresses;
CREATE TRIGGER trg_validate_address_pin_area
  BEFORE INSERT OR UPDATE OF area, lat, lng ON public.addresses
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_validate_address_pin_area();

NOTIFY pgrst, 'reload schema';