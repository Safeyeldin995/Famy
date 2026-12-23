-- Safety, blocks launch: nursing work is for verified nurses only.
-- (Product Owner decision, December 2026.)
--
-- 1. Injections and wound dressing: refused unless the provider is a verified
--    nurse, whatever needs_nursing says; choosing either stores
--    needs_nursing = true (column and elder_care_details) for any provider.
--    Checked on booking insert and on any change of provider, service or details.
-- 2. «زيارة تمريض منزلية» (elderly-companionship) is for nurses only: refused in
--    apply, service request, resubmit, resume and admin approval, and never
--    eligible in search, listing, bookable services or booking.
-- 3. A nurse who becomes a companion loses that service (the row is kept), and
--    cannot switch while a nursing booking is open.
-- 4. Companions keep daily care, overnight and doctor escort. Blood pressure,
--    blood sugar and giving tablets are now tasks of daily care.
--
-- A provider with care_type NULL is treated as "not a nurse": the visit can sit in
-- a draft until the type is chosen, but nothing nursing can be approved or booked.
--
-- No change to money, RLS or existing grants; no row is deleted.
-- Safe to re-run: CREATE OR REPLACE, DROP TRIGGER IF EXISTS, and the two
-- anchored patches skip when already applied.

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- The one nurse-only service
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.elder_care_nurse_only_service(p_service_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.services s
     WHERE s.id = p_service_id AND s.slug = 'elderly-companionship'
  );
$function$;

REVOKE ALL ON FUNCTION public.elder_care_nurse_only_service(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.elder_care_nurse_only_service(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 1. Bookings
-- ---------------------------------------------------------------------------
-- From the live definition: daily care gains bp, sugar and medications, and a
-- nursing task forces needs_nursing = true.
CREATE OR REPLACE FUNCTION public.elder_care_details_normalize(p_details jsonb, p_service_slug text, OUT normalized jsonb, OUT caregiver_gender_preference text)
 RETURNS record
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tasks text[] := '{}';
  v_presence text;
  v_access jsonb;
  v_value text;
  v_allowed text[];
BEGIN
  caregiver_gender_preference := NULL;
  normalized := NULL;
  IF p_details IS NULL OR jsonb_typeof(p_details) = 'null' THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Elder care details are required.' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(p_details) <> 'object' THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid elder care details.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_details) k
     WHERE k NOT IN ('tasks', 'home_presence', 'address_access', 'caregiver_gender_preference', 'needs_nursing')
  ) THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid elder care details.' USING ERRCODE = '23514';
  END IF;

  v_allowed := CASE p_service_slug
    WHEN 'elderly-companionship' THEN ARRAY['bp','sugar','medications','injections','wound_dressing','vitals']
    WHEN 'elderly-daily-assistance' THEN ARRAY['meals','hygiene','mobility','bp','sugar','medications','medication_reminders','companionship']
    WHEN 'elderly-overnight-assistance' THEN ARRAY['overnight_care']
    WHEN 'elderly-doctor-escort' THEN ARRAY['doctor_escort']
    ELSE NULL
  END;

  IF p_details ? 'tasks' THEN
    IF jsonb_typeof(p_details->'tasks') <> 'array' THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid elder care details.' USING ERRCODE = '23514';
    END IF;
    IF jsonb_array_length(p_details->'tasks') < 1 THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Choose at least one task.' USING ERRCODE = '23514';
    END IF;
    FOR v_value IN SELECT jsonb_array_elements_text(p_details->'tasks') LOOP
      IF v_allowed IS NULL OR NOT v_value = ANY (v_allowed) THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid elder care task.' USING ERRCODE = '23514';
      END IF;
      IF NOT v_value = ANY (v_tasks) THEN
        v_tasks := v_tasks || v_value;
      END IF;
    END LOOP;
  ELSE
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Elder care tasks are required.' USING ERRCODE = '23514';
  END IF;

  IF p_details ? 'home_presence' THEN
    v_presence := p_details->>'home_presence';
    IF v_presence NOT IN ('alone', 'family_present') THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid home presence.' USING ERRCODE = '23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Home presence is required.' USING ERRCODE = '23514';
  END IF;

  IF p_details ? 'address_access' THEN
    IF jsonb_typeof(p_details->'address_access') <> 'object' THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid address access.' USING ERRCODE = '23514';
    END IF;
    v_access := jsonb_build_object(
      'landmark', NULLIF(btrim(COALESCE(p_details#>>'{address_access,landmark}', '')), ''),
      'floor', NULLIF(btrim(COALESCE(p_details#>>'{address_access,floor}', '')), ''),
      'has_elevator', CASE
        WHEN p_details#>>'{address_access,has_elevator}' IS NULL THEN NULL
        WHEN lower(p_details#>>'{address_access,has_elevator}') IN ('true','1','yes') THEN true
        WHEN lower(p_details#>>'{address_access,has_elevator}') IN ('false','0','no') THEN false
        ELSE NULL
      END
    );
  END IF;

  IF p_details ? 'needs_nursing'
     AND jsonb_typeof(p_details->'needs_nursing') <> 'boolean' THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid elder care details.' USING ERRCODE = '23514';
  END IF;

  caregiver_gender_preference := NULLIF(btrim(COALESCE(p_details->>'caregiver_gender_preference', '')), '');
  IF caregiver_gender_preference IS NULL OR caregiver_gender_preference NOT IN ('male', 'female', 'any') THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Caregiver gender preference is required.' USING ERRCODE = '23514';
  END IF;

  normalized := jsonb_build_object(
    'tasks', to_jsonb(v_tasks),
    'home_presence', v_presence,
    'address_access', v_access
  ) || CASE
    -- Injections and wound dressing are nursing, whatever the client answered.
    WHEN v_tasks && ARRAY['injections','wound_dressing']
      THEN jsonb_build_object('needs_nursing', true)
    WHEN p_details ? 'needs_nursing'
      THEN jsonb_build_object('needs_nursing', (p_details->>'needs_nursing')::boolean)
    ELSE '{}'::jsonb END;
  RETURN;
END;
$function$;

CREATE OR REPLACE FUNCTION public.tg_elder_care_needs_nursing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_elder boolean;
  v_nursing_task boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.needs_nursing IS DISTINCT FROM OLD.needs_nursing THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Elder care booking details cannot change.'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.provider_id IS NOT DISTINCT FROM OLD.provider_id
       AND NEW.service_id IS NOT DISTINCT FROM OLD.service_id
       AND NEW.elder_care_details IS NOT DISTINCT FROM OLD.elder_care_details THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT c.slug = 'elderly-care' INTO v_is_elder
    FROM public.services s
    JOIN public.categories c ON c.id = s.category_id
   WHERE s.id = NEW.service_id;
  IF v_is_elder IS NOT TRUE THEN
    NEW.needs_nursing := NULL;
    RETURN NEW;
  END IF;

  v_nursing_task := COALESCE(
    NEW.elder_care_details->'tasks' ?| ARRAY['injections', 'wound_dressing'], false);

  IF TG_OP = 'INSERT' OR NEW.service_id IS DISTINCT FROM OLD.service_id
     OR NEW.elder_care_details IS DISTINCT FROM OLD.elder_care_details THEN
    NEW.needs_nursing := COALESCE((NEW.elder_care_details->>'needs_nursing')::boolean, false);
  END IF;
  IF v_nursing_task THEN
    NEW.needs_nursing := true;
    NEW.elder_care_details := NEW.elder_care_details || jsonb_build_object('needs_nursing', true);
  END IF;

  IF NEW.provider_id IS NOT NULL
     AND (NEW.needs_nursing IS TRUE OR public.elder_care_nurse_only_service(NEW.service_id)) THEN
    -- Serialize with a nurse <-> companion switch (tg_elder_care_type_to_companion).
    PERFORM 1 FROM public.providers p WHERE p.id = NEW.provider_id FOR SHARE;
    -- care_type = nurse and approved nursing papers; NULL care_type is not a nurse.
    IF NOT public.provider_elder_care_licensed_badge(NEW.provider_id) THEN
      RAISE EXCEPTION 'BOOKING_NURSE_REQUIRED: This booking needs a nurse.'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_elder_care_needs_nursing ON public.bookings;
CREATE TRIGGER trg_elder_care_needs_nursing
  BEFORE INSERT OR UPDATE OF provider_id, service_id, elder_care_details, needs_nursing
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.tg_elder_care_needs_nursing();

-- ---------------------------------------------------------------------------
-- 2. The nursing visit: never requested, approved or resumed by a companion
-- ---------------------------------------------------------------------------
-- Approval without a chosen type or without approved papers is already refused
-- by tg_guard_provider_services (provider_elder_care_nurse_verified).
CREATE OR REPLACE FUNCTION public.tg_elder_care_nurse_only_service()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status NOT IN ('pending', 'approved') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.service_id IS NOT DISTINCT FROM OLD.service_id
     AND NEW.provider_id IS NOT DISTINCT FROM OLD.provider_id THEN
    RETURN NEW;
  END IF;
  IF public.elder_care_nurse_only_service(NEW.service_id)
     AND EXISTS (
       SELECT 1 FROM public.providers p
        WHERE p.id = NEW.provider_id
          AND p.care_type = 'companion'::public.provider_care_type
     ) THEN
    RAISE EXCEPTION 'ELDER_CARE_NURSE_ONLY_SERVICE: The home nursing visit is for nurses only.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_elder_care_nurse_only_service() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_elder_care_nurse_only_service ON public.provider_services;
CREATE TRIGGER trg_elder_care_nurse_only_service
  BEFORE INSERT OR UPDATE OF status, service_id, provider_id ON public.provider_services
  FOR EACH ROW EXECUTE FUNCTION public.tg_elder_care_nurse_only_service();

-- Eligibility feeds member and guest search, provider details, bookable
-- services, matching and create_booking. Single-line anchor: LF or CRLF body.
DO $do$
DECLARE
  v_fn constant regprocedure :=
    'public.marketplace_eligibility_internal(uuid,uuid,uuid,text)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_old constant text := 'OR public.provider_elder_care_nurse_verified(c.id)';
  v_new constant text :=
    'OR (public.provider_elder_care_nurse_verified(c.id)'
    || ' AND (NOT public.elder_care_nurse_only_service(c.service_id)'
    || ' OR c.care_type = ''nurse''::public.provider_care_type))';
BEGIN
  IF position('elder_care_nurse_only_service' IN v_def) > 0 THEN
    RETURN; -- already patched
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'nurse-only elder care: marketplace eligibility anchor not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;

-- Submit and approval list it like any other missing item. A rejected or removed
-- row does not count: the admin clears it by rejecting the visit.
DO $do$
DECLARE
  v_fn constant regprocedure := 'public.provider_onboarding_requirements(uuid)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_old constant text := '  -- Nursing documents only while an elder-care service is selected: a stale';
  v_new constant text :=
       E'  IF v_provider.care_type = ''companion''::public.provider_care_type\n'
    || E'     AND EXISTS (\n'
    || E'       SELECT 1 FROM public.provider_services ps\n'
    || E'        WHERE ps.provider_id = p_provider_id\n'
    || E'          AND ps.status NOT IN (''rejected'', ''removed'')\n'
    || E'          AND public.elder_care_nurse_only_service(ps.service_id)\n'
    || E'     ) THEN\n'
    || E'    v_errors := v_errors || jsonb_build_object(''elder_care'', ''elder_care_nurse_only_service'');\n'
    || E'    v_missing := array_append(v_missing, ''elder_care_nurse_only_service'');\n'
    || E'    v_complete := false;\n'
    || E'  END IF;\n\n';
  -- The visit's price is not judged for a companion: only its presence is.
  v_price_old constant text := 'AND s.provider_pricing_allowed';
  v_price_new constant text :=
    'AND s.provider_pricing_allowed'
    || ' AND NOT (v_provider.care_type IS NOT DISTINCT FROM ''companion''::public.provider_care_type'
    || ' AND public.elder_care_nurse_only_service(s.id))';
BEGIN
  IF position('elder_care_nurse_only_service' IN v_def) > 0 THEN
    RETURN; -- already patched
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1
     OR (length(v_def) - length(replace(v_def, v_price_old, ''))) / length(v_price_old) <> 1 THEN
    RAISE EXCEPTION 'nurse-only elder care: onboarding requirements anchors not found exactly once';
  END IF;
  EXECUTE replace(replace(v_def, v_old, v_new || v_old), v_price_old, v_price_new);
END
$do$;

-- ---------------------------------------------------------------------------
-- 3. Nurse to companion
-- ---------------------------------------------------------------------------
-- From the live definition: the visit's price no longer blocks the switch, and
-- a companion's skills never include injections or wounds. The public terms
-- report licensed = true for a verified nurse only.
CREATE OR REPLACE FUNCTION public.provider_set_elder_care_terms(p_care_type provider_care_type, p_skills text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_provider public.providers;
  v_skill text;
  v_allowed constant text[] := ARRAY[
    'injections','wounds','diabetes','dementia','bedridden','post_surgery','basic_physio'
  ];
  v_clean text[] := '{}';
  v_bad record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_provider FROM public.providers WHERE profile_id = v_uid FOR UPDATE;
  IF v_provider.id IS NULL THEN
    RAISE EXCEPTION 'Provider authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_care_type IS NULL THEN
    RAISE EXCEPTION 'ELDER_CARE_TYPE_REQUIRED' USING ERRCODE = '23514';
  END IF;
  IF p_care_type = 'companion'::public.provider_care_type AND NOT public.elder_care_allow_companions() THEN
    RAISE EXCEPTION 'ELDER_CARE_COMPANION_DISABLED' USING ERRCODE = '23514';
  END IF;
  FOREACH v_skill IN ARRAY COALESCE(p_skills, '{}') LOOP
    IF v_skill = ANY (v_allowed) AND NOT v_skill = ANY (v_clean) THEN
      v_clean := v_clean || v_skill;
    ELSIF v_skill IS NOT NULL AND btrim(v_skill) <> '' AND NOT v_skill = ANY (v_allowed) THEN
      RAISE EXCEPTION 'ELDER_CARE_SKILL_INVALID' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  -- A companion gives no injections and dresses no wounds, so never advertises them.
  IF p_care_type = 'companion'::public.provider_care_type THEN
    v_clean := array_remove(array_remove(v_clean, 'injections'), 'wounds');
  END IF;

  IF v_provider.onboarding_status::text = 'APPROVED'
     AND v_provider.care_type IS DISTINCT FROM p_care_type THEN
    SELECT r.min_price, r.max_price INTO v_bad
      FROM public.provider_services ps
      JOIN public.services s ON s.id = ps.service_id
      JOIN public.categories c ON c.id = s.category_id
     CROSS JOIN LATERAL (
       SELECT CASE WHEN p_care_type = 'companion'::public.provider_care_type
                   THEN (public.elder_care_companion_price_range()).min_price
                   ELSE s.minimum_price END AS min_price,
              CASE WHEN p_care_type = 'companion'::public.provider_care_type
                   THEN (public.elder_care_companion_price_range()).max_price
                   ELSE s.maximum_price END AS max_price
     ) r
     WHERE ps.provider_id = v_provider.id
       AND ps.status IN ('pending', 'approved', 'paused')
       AND c.slug = 'elderly-care'
       AND s.pricing_model = 'hourly'
       -- The nursing visit is retired for a companion, so its price does not count.
       AND NOT (p_care_type = 'companion'::public.provider_care_type
                AND public.elder_care_nurse_only_service(s.id))
       AND COALESCE(ps.price_override, v_provider.hourly_rate) IS NOT NULL
       AND (COALESCE(ps.price_override, v_provider.hourly_rate) < r.min_price
            OR COALESCE(ps.price_override, v_provider.hourly_rate) > r.max_price)
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'ELDER_CARE_TYPE_PRICE_OUT_OF_RANGE: min=% max=%',
        trim_scale(v_bad.min_price), trim_scale(v_bad.max_price)
        USING ERRCODE = '23514';
    END IF;
  END IF;

  PERFORM set_config('app.elder_care_terms_update', '1', true);
  UPDATE public.providers
     SET care_type = p_care_type,
         elder_care_skills = v_clean
   WHERE id = v_provider.id;
  PERFORM set_config('app.elder_care_terms_update', '', true);
  RETURN jsonb_build_object('care_type', p_care_type::text, 'skills', to_jsonb(v_clean));
END;
$function$;

CREATE OR REPLACE FUNCTION public.elder_care_provider_terms(p_provider_ids uuid[])
 RETURNS TABLE(provider_id uuid, care_type provider_care_type, elder_care_skills text[], licensed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    p.id,
    p.care_type,
    CASE WHEN p.care_type = 'companion'::public.provider_care_type
      THEN array_remove(array_remove(p.elder_care_skills, 'injections'), 'wounds')
      ELSE p.elder_care_skills END,
    -- Nurses only: provider_elder_care_nurse_verified is also true for a companion.
    public.provider_elder_care_licensed_badge(p.id)
  FROM public.providers p
  WHERE p.id = ANY (p_provider_ids[1:200])
    AND p.onboarding_status = 'APPROVED';
$function$;

CREATE OR REPLACE FUNCTION public.tg_elder_care_type_to_companion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_lifecycle text := COALESCE(current_setting('app.provider_service_lifecycle', true), '');
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.bookings b
     WHERE b.provider_id = NEW.id
       AND b.status IN ('pending', 'confirmed', 'on_the_way', 'arrived',
                        'arrival_confirmed', 'in_progress', 'completion_requested')
       AND (b.needs_nursing IS TRUE
            OR b.elder_care_details->'tasks' ?| ARRAY['injections', 'wound_dressing']
            OR public.elder_care_nurse_only_service(b.service_id))
  ) THEN
    RAISE EXCEPTION 'ELDER_CARE_OPEN_NURSING_BOOKINGS: Finish or cancel the open nursing bookings first.'
      USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.provider_service_lifecycle', '1', true);
  IF NEW.onboarding_status::text IN ('APPROVED', 'SUSPENDED') THEN
    -- Same status as a service the provider removes: kept, hidden, can be requested again.
    UPDATE public.provider_services ps
       SET status = 'removed'
     WHERE ps.provider_id = NEW.id
       AND ps.status IN ('pending', 'approved', 'paused')
       AND public.elder_care_nurse_only_service(ps.service_id);
  ELSE
    -- An application: an accepted visit is taken back. A pending one stays and is
    -- reported by provider_onboarding_requirements until it is removed or rejected.
    UPDATE public.provider_services ps
       SET status = 'rejected',
           rejection_reason = 'زيارة التمريض المنزلية للممرضين والممرضات فقط'
     WHERE ps.provider_id = NEW.id
       AND ps.status IN ('approved', 'paused')
       AND public.elder_care_nurse_only_service(ps.service_id);
  END IF;
  PERFORM set_config('app.provider_service_lifecycle', v_lifecycle, true);
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_elder_care_type_to_companion() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_elder_care_type_to_companion ON public.providers;
CREATE TRIGGER trg_elder_care_type_to_companion
  AFTER UPDATE OF care_type ON public.providers
  FOR EACH ROW
  WHEN (NEW.care_type = 'companion'::public.provider_care_type
        AND OLD.care_type IS DISTINCT FROM NEW.care_type)
  EXECUTE FUNCTION public.tg_elder_care_type_to_companion();

-- ---------------------------------------------------------------------------
-- Existing rows: companions already holding the visit (same rule as above)
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_lifecycle text := COALESCE(current_setting('app.provider_service_lifecycle', true), '');
  v_open integer;
BEGIN
  PERFORM set_config('app.provider_service_lifecycle', '1', true);
  UPDATE public.provider_services ps
     SET status = CASE WHEN p.onboarding_status::text IN ('APPROVED', 'SUSPENDED')
                       THEN 'removed' ELSE 'rejected' END,
         rejection_reason = CASE WHEN p.onboarding_status::text IN ('APPROVED', 'SUSPENDED')
                       THEN ps.rejection_reason
                       ELSE 'زيارة التمريض المنزلية للممرضين والممرضات فقط' END
    FROM public.providers p
   WHERE p.id = ps.provider_id
     AND p.care_type = 'companion'::public.provider_care_type
     AND public.elder_care_nurse_only_service(ps.service_id)
     AND (ps.status IN ('approved', 'paused')
          OR (ps.status = 'pending' AND p.onboarding_status::text IN ('APPROVED', 'SUSPENDED')));
  PERFORM set_config('app.provider_service_lifecycle', v_lifecycle, true);

  -- Open bookings are not changed here; the admin must reassign or cancel them.
  SELECT count(*) INTO v_open
    FROM public.bookings b
    JOIN public.providers p ON p.id = b.provider_id
   WHERE p.care_type IS DISTINCT FROM 'nurse'::public.provider_care_type
     AND b.status IN ('pending', 'confirmed', 'on_the_way', 'arrived',
                      'arrival_confirmed', 'in_progress', 'completion_requested')
     AND (b.needs_nursing IS TRUE
          OR b.elder_care_details->'tasks' ?| ARRAY['injections', 'wound_dressing']
          OR public.elder_care_nurse_only_service(b.service_id));
  IF v_open > 0 THEN
    RAISE WARNING 'nurse-only elder care: % open nursing booking(s) with a non-nurse need an admin', v_open;
  END IF;
END
$do$;
