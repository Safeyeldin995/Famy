-- Undo: delete zone_services rows for these 4 elder-care services in Sheikh Zayed and
-- 6th of October, or untick those services on the admin zones page for each zone.
--
-- Links elder care services to the two launch zones (Sheikh Zayed, 6th of October)
-- so at-home booking can discover them (#1042).

DO $$
DECLARE
  v_zones int;
  v_services int;
  v_links int;
BEGIN
  SELECT count(*) INTO v_zones
    FROM public.zones
   WHERE id IN ('42029fe4-cfa6-4830-b5d9-41a9c9ac4abc', 'f3ac22d0-2cd8-4f9a-a633-69a2840aaa79')
     AND is_active;

  -- A new or test database does not have the launch zones.
  IF v_zones = 0 THEN
    RAISE NOTICE 'elder care zones: launch zones not present, nothing to do';
    RETURN;
  END IF;

  SELECT count(*) INTO v_services
    FROM public.services
   WHERE slug IN ('elderly-companionship', 'elderly-daily-assistance', 'elderly-overnight-assistance', 'elderly-doctor-escort')
     AND is_active AND deleted_at IS NULL;

  IF v_zones <> 2 OR v_services <> 4 THEN
    RAISE EXCEPTION 'elder care zones: expected 2 zones and 4 services, found % and %', v_zones, v_services;
  END IF;

  PERFORM set_config('app.audit_reason', 'Elder care linked to the launch zones (#1042)', true);

  INSERT INTO public.zone_services (zone_id, service_id)
  SELECT z.id, s.id
    FROM public.zones z
    CROSS JOIN public.services s
   WHERE z.id IN ('42029fe4-cfa6-4830-b5d9-41a9c9ac4abc', 'f3ac22d0-2cd8-4f9a-a633-69a2840aaa79')
     AND s.slug IN ('elderly-companionship', 'elderly-daily-assistance', 'elderly-overnight-assistance', 'elderly-doctor-escort')
  ON CONFLICT (zone_id, service_id) DO NOTHING;

  SELECT count(*) INTO v_links
    FROM public.zone_services zs
    JOIN public.services s ON s.id = zs.service_id
   WHERE zs.zone_id IN ('42029fe4-cfa6-4830-b5d9-41a9c9ac4abc', 'f3ac22d0-2cd8-4f9a-a633-69a2840aaa79')
     AND s.slug IN ('elderly-companionship', 'elderly-daily-assistance', 'elderly-overnight-assistance', 'elderly-doctor-escort');

  IF v_links <> 8 THEN
    RAISE EXCEPTION 'elder care zones: expected 8 links, found %', v_links;
  END IF;
  RAISE NOTICE 'elder care zones: % links in place', v_links;
END;
$$;