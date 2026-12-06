-- Elder care (رعاية كبار السن) part A: catalog, nurse rules, booking details,
-- health snapshots, visit reports (PO / issue #835).
--
-- Reuses slugs elderly-companionship, elderly-daily-assistance,
-- elderly-overnight-assistance; adds elderly-doctor-escort.
-- Nurses only while settings.elder_care_allow_companions is off.
-- Caregiver gender preference is enforced in marketplace search and create_booking.
-- Health snapshots follow booking_children RLS (assigned provider after confirm + admins).
-- Functions are patched in place with single-anchor assertions where possible.

-- ---------------------------------------------------------------------------
-- Settings (enum values live in 20261206120000_elder_care_document_types.sql)
-- ---------------------------------------------------------------------------
INSERT INTO public.settings (key, value)
VALUES ('elder_care_allow_companions', 'false'::jsonb)
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      updated_at = now()
WHERE public.settings.value IS DISTINCT FROM EXCLUDED.value;

CREATE OR REPLACE FUNCTION public.elder_care_allow_companions()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT (value #>> '{}')::boolean FROM public.settings WHERE key = 'elder_care_allow_companions'), false);
$$;

REVOKE ALL ON FUNCTION public.elder_care_allow_companions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.elder_care_allow_companions() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Category and services
-- ---------------------------------------------------------------------------
UPDATE public.categories
   SET name_en = 'Elder care',
       name_ar = 'رعاية كبار السن',
       is_active = true,
       online_allowed = false,
       updated_at = now()
 WHERE slug = 'elderly-care';

UPDATE public.services AS s
   SET name_en = v.name_en,
       name_ar = v.name_ar,
       is_active = true,
       online_allowed = false,
       minimum_price = v.minimum_price,
       maximum_price = v.maximum_price,
       pricing_model = v.pricing_model,
       duration_min = v.duration_min,
       fixed_start_time = v.fixed_start_time,
       provider_pricing_allowed = true,
       updated_at = now()
  FROM (VALUES
    ('elderly-companionship', 'Home nursing visit', 'زيارة تمريض منزلية', 220::numeric, 800::numeric, 'hourly', 60, NULL::time),
    ('elderly-daily-assistance', 'Daily elder care', 'رعاية يومية ومرافقة', 280::numeric, 1200::numeric, 'hourly', 60, NULL::time),
    ('elderly-overnight-assistance', 'Overnight elder care', 'مبيت ليلي', 900::numeric, 3500::numeric, 'fixed', 720, time '18:00'),
    ('elderly-doctor-escort', 'Doctor visit escort', 'مرافقة لزيارة طبيب', 220::numeric, 800::numeric, 'hourly', 60, NULL::time)
  ) AS v(slug, name_en, name_ar, minimum_price, maximum_price, pricing_model, duration_min, fixed_start_time)
 WHERE s.slug = v.slug;

INSERT INTO public.services (
  category_id, slug, name_en, name_ar, base_price, duration_min, pricing_model,
  is_active, minimum_price, maximum_price, provider_pricing_allowed, online_allowed, fixed_start_time
)
SELECT c.id, 'elderly-doctor-escort', 'Doctor visit escort', 'مرافقة لزيارة طبيب',
       0, 60, 'hourly', true, 220, 800, true, false, NULL
  FROM public.categories c
 WHERE c.slug = 'elderly-care'
ON CONFLICT (slug) DO UPDATE SET
  category_id = EXCLUDED.category_id,
  name_en = EXCLUDED.name_en,
  name_ar = EXCLUDED.name_ar,
  is_active = true,
  online_allowed = false,
  minimum_price = EXCLUDED.minimum_price,
  maximum_price = EXCLUDED.maximum_price,
  pricing_model = EXCLUDED.pricing_model,
  duration_min = EXCLUDED.duration_min,
  provider_pricing_allowed = true;

-- Launch scope: elder care is bookable like the other home doors.
DO $$
DECLARE
  v_def text;
  v_new text;
  v_fn regprocedure := 'public.is_phase1_category_slug(text)'::regprocedure;
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF position('''elderly-care''' IN v_def) > 0 THEN
    RETURN;
  END IF;
  v_new := replace(v_def, '''languages'')', '''languages'', ''elderly-care'')');
  IF v_new = v_def THEN
    RAISE EXCEPTION 'elder care: is_phase1_category_slug languages anchor missing';
  END IF;
  EXECUTE v_new;
END
$$;

-- ---------------------------------------------------------------------------
-- Provider elder-care profile
-- ---------------------------------------------------------------------------
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS care_type public.provider_care_type,
  ADD COLUMN IF NOT EXISTS elder_care_skills text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.providers.care_type IS
  'Elder care: nurse or companion (companions only when elder_care_allow_companions is on).';
COMMENT ON COLUMN public.providers.elder_care_skills IS
  'Optional elder-care skill chips declared by the provider.';

-- ---------------------------------------------------------------------------
-- Family member elder fields + relationship values
-- ---------------------------------------------------------------------------
ALTER TABLE public.family_members
  ADD COLUMN IF NOT EXISTS elder_mobility text,
  ADD COLUMN IF NOT EXISTS elder_conditions jsonb,
  ADD COLUMN IF NOT EXISTS medications text,
  ADD COLUMN IF NOT EXISTS doctor_name text,
  ADD COLUMN IF NOT EXISTS doctor_phone text;

ALTER TABLE public.family_members DROP CONSTRAINT IF EXISTS family_members_relationship_check;
ALTER TABLE public.family_members ADD CONSTRAINT family_members_relationship_check
  CHECK (relationship IN (
    'spouse','son','daughter','father','mother','sibling',
    'grandparent','grandfather','grandmother','other'
  ));

ALTER TABLE public.family_members DROP CONSTRAINT IF EXISTS family_members_elder_mobility_check;
ALTER TABLE public.family_members ADD CONSTRAINT family_members_elder_mobility_check
  CHECK (elder_mobility IS NULL OR elder_mobility IN ('independent','assisted','wheelchair','bedridden'));

-- ---------------------------------------------------------------------------
-- Booking fields
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS caregiver_gender_preference text,
  ADD COLUMN IF NOT EXISTS elder_care_details jsonb;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_caregiver_gender_preference_check;
ALTER TABLE public.bookings ADD CONSTRAINT bookings_caregiver_gender_preference_check
  CHECK (caregiver_gender_preference IS NULL OR caregiver_gender_preference IN ('male','female','any'));

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_elder_care_details_object;
ALTER TABLE public.bookings ADD CONSTRAINT bookings_elder_care_details_object
  CHECK (elder_care_details IS NULL OR jsonb_typeof(elder_care_details) = 'object');

COMMENT ON COLUMN public.bookings.caregiver_gender_preference IS
  'Elder care: male, female, or any (لا يهم). Hard filter for matching and booking.';
COMMENT ON COLUMN public.bookings.elder_care_details IS
  'Elder care request: tasks, home_presence, address_access {landmark,floor,has_elevator}.';

-- ---------------------------------------------------------------------------
-- Elder health snapshot (privacy same as booking_children)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_elders (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  family_member_id uuid REFERENCES public.family_members(id) ON DELETE SET NULL,
  full_name text,
  relationship text,
  date_of_birth date,
  gender text,
  allergies text,
  medical_notes text,
  medications text,
  elder_mobility text,
  elder_conditions jsonb,
  doctor_name text,
  doctor_phone text,
  emergency_contact_name text,
  emergency_contact_phone text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_elders_family_member_id
  ON public.booking_elders (family_member_id);

ALTER TABLE public.booking_elders ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.booking_elders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.booking_elders TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.booking_elders TO service_role;

DROP POLICY IF EXISTS booking_elders_admin_all ON public.booking_elders;
CREATE POLICY booking_elders_admin_all ON public.booking_elders
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'::public.app_role));

DROP POLICY IF EXISTS booking_elders_customer_read ON public.booking_elders;
CREATE POLICY booking_elders_customer_read ON public.booking_elders
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.bookings b
     WHERE b.id = booking_elders.booking_id
       AND b.customer_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS booking_elders_provider_read ON public.booking_elders;
CREATE POLICY booking_elders_provider_read ON public.booking_elders
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
      FROM public.bookings b
      JOIN public.providers p ON p.id = b.provider_id
     WHERE b.id = booking_elders.booking_id
       AND p.profile_id = (SELECT auth.uid())
       AND b.status = ANY (ARRAY[
         'confirmed'::public.booking_status,
         'on_the_way'::public.booking_status,
         'arrived'::public.booking_status,
         'arrival_confirmed'::public.booking_status,
         'in_progress'::public.booking_status,
         'completion_requested'::public.booking_status
       ])
  ));

-- ---------------------------------------------------------------------------
-- Visit reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.elder_visit_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  family_member_id uuid REFERENCES public.family_members(id) ON DELETE SET NULL,
  blood_pressure_systolic smallint,
  blood_pressure_diastolic smallint,
  blood_sugar numeric(6,2),
  temperature_c numeric(4,1),
  pulse smallint,
  medications_given jsonb NOT NULL DEFAULT '[]'::jsonb,
  medications_other text,
  general_condition text NOT NULL,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT elder_visit_reports_bp_sys_range
    CHECK (blood_pressure_systolic IS NULL OR blood_pressure_systolic BETWEEN 60 AND 260),
  CONSTRAINT elder_visit_reports_bp_dia_range
    CHECK (blood_pressure_diastolic IS NULL OR blood_pressure_diastolic BETWEEN 30 AND 160),
  CONSTRAINT elder_visit_reports_sugar_range
    CHECK (blood_sugar IS NULL OR (blood_sugar >= 20 AND blood_sugar <= 600)),
  CONSTRAINT elder_visit_reports_temp_range
    CHECK (temperature_c IS NULL OR (temperature_c >= 34 AND temperature_c <= 43)),
  CONSTRAINT elder_visit_reports_pulse_range
    CHECK (pulse IS NULL OR (pulse BETWEEN 30 AND 220)),
  CONSTRAINT elder_visit_reports_condition_check
    CHECK (general_condition IN ('stable','needs_follow_up','needs_doctor')),
  CONSTRAINT elder_visit_reports_notes_len
    CHECK (notes IS NULL OR char_length(notes) <= 2000),
  CONSTRAINT elder_visit_reports_meds_other_len
    CHECK (medications_other IS NULL OR char_length(medications_other) <= 1000)
);

CREATE INDEX IF NOT EXISTS idx_elder_visit_reports_family_member_id
  ON public.elder_visit_reports (family_member_id);
CREATE INDEX IF NOT EXISTS idx_elder_visit_reports_created_by
  ON public.elder_visit_reports (created_by);

ALTER TABLE public.elder_visit_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.elder_visit_reports FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Nurse verification helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provider_elder_care_nurse_verified(p_provider_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM public.providers p
      JOIN public.provider_onboarding_details d ON d.provider_id = p.id
     WHERE p.id = p_provider_id
       AND NULLIF(btrim(d.gender), '') IN ('male', 'female')
       AND (
         p.care_type = 'nurse'::public.provider_care_type
         OR (
           p.care_type = 'companion'::public.provider_care_type
           AND public.elder_care_allow_companions()
         )
       )
    )
    AND public.provider_required_documents_approved(p_provider_id)
    AND EXISTS (
      SELECT 1 FROM public.provider_documents d
       WHERE d.provider_id = p_provider_id
         AND d.type = 'nursing_syndicate_card'
         AND d.status = 'approved'
    )
    AND EXISTS (
      SELECT 1 FROM public.provider_documents d
       WHERE d.provider_id = p_provider_id
         AND d.type = 'nursing_qualification'
         AND d.status = 'approved'
    );
$$;

REVOKE ALL ON FUNCTION public.provider_elder_care_nurse_verified(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provider_elder_care_nurse_verified(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.provider_elder_care_licensed_badge(p_provider_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.provider_elder_care_nurse_verified(p_provider_id);
$$;

REVOKE ALL ON FUNCTION public.provider_elder_care_licensed_badge(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.provider_elder_care_licensed_badge(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.provider_onboarding_gender(p_provider_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(btrim(d.gender), '')
    FROM public.provider_onboarding_details d
   WHERE d.provider_id = p_provider_id;
$$;

REVOKE ALL ON FUNCTION public.provider_onboarding_gender(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provider_onboarding_gender(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.provider_gender_matches_preference(
  p_provider_id uuid,
  p_preference text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(NULLIF(btrim(p_preference), ''), 'any') = 'any'
    OR public.provider_onboarding_gender(p_provider_id) = NULLIF(btrim(p_preference), '');
$$;

REVOKE ALL ON FUNCTION public.provider_gender_matches_preference(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provider_gender_matches_preference(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Elder care details normalizer
-- ---------------------------------------------------------------------------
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
     WHERE k NOT IN ('tasks', 'home_presence', 'address_access', 'caregiver_gender_preference')
  ) THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid elder care details.' USING ERRCODE = '23514';
  END IF;

  v_allowed := CASE p_service_slug
    WHEN 'elderly-companionship' THEN ARRAY['bp','sugar','medications','injections','wound_dressing','vitals']
    WHEN 'elderly-daily-assistance' THEN ARRAY['meals','hygiene','mobility','medication_reminders','companionship']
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

  caregiver_gender_preference := NULLIF(btrim(COALESCE(p_details->>'caregiver_gender_preference', '')), '');
  IF caregiver_gender_preference IS NULL OR caregiver_gender_preference NOT IN ('male', 'female', 'any') THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Caregiver gender preference is required.' USING ERRCODE = '23514';
  END IF;

  normalized := jsonb_build_object(
    'tasks', to_jsonb(v_tasks),
    'home_presence', v_presence,
    'address_access', v_access
  );
  RETURN;
END;
$function$;

REVOKE ALL ON FUNCTION public.elder_care_details_normalize(jsonb, text) FROM PUBLIC, anon, authenticated;

-- Lock elder-care booking fields after insert.
CREATE OR REPLACE FUNCTION public.tg_lock_elder_care_booking_terms()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.caregiver_gender_preference IS DISTINCT FROM OLD.caregiver_gender_preference
     OR NEW.elder_care_details IS DISTINCT FROM OLD.elder_care_details THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Elder care booking details cannot change.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_lock_elder_care_booking_terms() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_lock_elder_care_booking_terms ON public.bookings;
CREATE TRIGGER trg_lock_elder_care_booking_terms
  BEFORE UPDATE OF caregiver_gender_preference, elder_care_details ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.tg_lock_elder_care_booking_terms();

-- Provider terms for elder care.
CREATE OR REPLACE FUNCTION public.provider_set_elder_care_terms(
  p_care_type public.provider_care_type,
  p_skills text[] DEFAULT '{}'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_provider_id uuid;
  v_skill text;
  v_allowed constant text[] := ARRAY[
    'injections','wounds','diabetes','dementia','bedridden','post_surgery','basic_physio'
  ];
  v_clean text[] := '{}';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_provider_id FROM public.providers WHERE profile_id = v_uid;
  IF v_provider_id IS NULL THEN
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
  PERFORM set_config('app.elder_care_terms_update', '1', true);
  UPDATE public.providers
     SET care_type = p_care_type,
         elder_care_skills = v_clean
   WHERE id = v_provider_id;
  PERFORM set_config('app.elder_care_terms_update', '', true);
  RETURN jsonb_build_object('care_type', p_care_type::text, 'skills', to_jsonb(v_clean));
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_set_elder_care_terms(public.provider_care_type, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_set_elder_care_terms(public.provider_care_type, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.tg_guard_provider_elder_care_terms()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon')
     OR current_setting('app.elder_care_terms_update', true) = '1' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.care_type := NULL;
    NEW.elder_care_skills := '{}';
    RETURN NEW;
  END IF;
  IF NEW.care_type IS DISTINCT FROM OLD.care_type
     OR NEW.elder_care_skills IS DISTINCT FROM OLD.elder_care_skills THEN
    RAISE EXCEPTION 'Elder care terms can only be changed through provider_set_elder_care_terms.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_provider_elder_care_terms ON public.providers;
CREATE TRIGGER trg_guard_provider_elder_care_terms
  BEFORE INSERT OR UPDATE ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_provider_elder_care_terms();

-- ---------------------------------------------------------------------------
-- marketplace_eligibility_internal: verified nurse + gender not required here
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_def text;
  v_anchor constant text := E'      ) AS babysitting_bookable\n    FROM candidates c';
  v_new constant text :=
    E'      ) AS babysitting_bookable,\n'
    || E'      (\n'
    || E'        NOT EXISTS (\n'
    || E'          SELECT 1 FROM public.services s_ec\n'
    || E'          JOIN public.categories cat_ec ON cat_ec.id = s_ec.category_id\n'
    || E'          WHERE s_ec.id = c.service_id AND cat_ec.slug = ''elderly-care''\n'
    || E'        )\n'
    || E'        OR public.provider_elder_care_nurse_verified(c.id)\n'
    || E'      ) AS elder_care_bookable\n'
    || E'    FROM candidates c';
  v_marker constant text := 'elder_care_bookable';
BEGIN
  v_def := pg_get_functiondef('public.marketplace_eligibility_internal(uuid,uuid,uuid,text)'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: marketplace babysitting anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);
  v_def := replace(v_def, E'        AND x.babysitting_bookable\n', E'        AND x.babysitting_bookable\n        AND x.elder_care_bookable\n');
  v_def := replace(
    v_def,
    E'      CASE WHEN NOT f.babysitting_bookable\n        THEN ''Babysitting maximum children or age-group capabilities are not declared'' END',
    E'      CASE WHEN NOT f.babysitting_bookable\n        THEN ''Babysitting maximum children or age-group capabilities are not declared'' END,\n'
    || E'      CASE WHEN NOT f.elder_care_bookable\n        THEN ''Elder care requires a verified nurse profile and approved nursing documents'' END'
  );
  EXECUTE v_def;
END
$do$;

-- ---------------------------------------------------------------------------
-- tg_guard_provider_services: block elder care approval without verification
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_def text;
  v_anchor constant text :=
    E'    WHERE s.id = NEW.service_id;\n    IF v_category_slug IN (''tutoring'', ''quran'', ''music'', ''languages'')\n';
  v_marker constant text := 'elder care nurse verification';
BEGIN
  v_def := pg_get_functiondef('public.tg_guard_provider_services()'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: tg_guard_provider_services anchor not found exactly once';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    E'    WHERE s.id = NEW.service_id;\n'
    || E'    -- elder care nurse verification\n'
    || E'    IF v_category_slug = ''elderly-care''\n'
    || E'       AND NOT public.provider_elder_care_nurse_verified(NEW.provider_id) THEN\n'
    || E'      RAISE EXCEPTION ''PROVIDER_SERVICE_INELIGIBLE: Elder care requires verified nursing credentials.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF v_category_slug IN (''tutoring'', ''quran'', ''music'', ''languages'')\n'
  );
END
$do$;

-- ---------------------------------------------------------------------------
-- search_marketplace_providers: optional caregiver gender preference (4th arg)
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_proc_3 regprocedure;
  v_def text;
  v_new text;
  v_marker constant text := 'p_caregiver_gender_preference';
  v_anchor text;
  v_repl text;
BEGIN
  IF to_regprocedure('public.search_marketplace_providers(uuid,uuid,text,text)') IS NOT NULL THEN
    EXECUTE 'DROP FUNCTION IF EXISTS public.search_marketplace_providers(uuid, uuid, text)';
    RETURN;
  END IF;
  v_proc_3 := to_regprocedure('public.search_marketplace_providers(uuid,uuid,text)');
  IF v_proc_3 IS NULL THEN
    RAISE EXCEPTION 'elder care: search_marketplace_providers(uuid,uuid,text) missing';
  END IF;
  v_def := pg_get_functiondef(v_proc_3);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;

  v_anchor := 'p_service_mode text DEFAULT ''in_person''::text)';
  v_repl := 'p_service_mode text DEFAULT ''in_person''::text, p_caregiver_gender_preference text DEFAULT NULL::text)';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: search_marketplace_providers signature anchor not found exactly once';
  END IF;
  v_new := replace(v_def, v_anchor, v_repl);

  v_anchor := E'  v_address uuid := CASE WHEN v_mode = ''online'' THEN NULL ELSE p_address_id END;\nBEGIN\n';
  v_repl := E'  v_address uuid := CASE WHEN v_mode = ''online'' THEN NULL ELSE p_address_id END;\n'
    || E'  v_gender_pref text := NULLIF(btrim(COALESCE(p_caregiver_gender_preference, '''')), '''');\nBEGIN\n'
    || E'  IF v_gender_pref IS NOT NULL AND v_gender_pref NOT IN (''male'', ''female'', ''any'') THEN\n'
    || E'    RAISE EXCEPTION ''Invalid caregiver gender preference'' USING ERRCODE = ''23514'';\n'
    || E'  END IF;\n';
  IF (length(v_new) - length(replace(v_new, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: search_marketplace_providers declare anchor not found exactly once';
  END IF;
  v_new := replace(v_new, v_anchor, v_repl);

  v_anchor := E'    AND NOT public.provider_hidden_from_discovery(p.id)';
  IF (length(v_new) - length(replace(v_new, v_anchor, ''))) / length(v_anchor) = 1 THEN
    v_new := replace(
      v_new,
      v_anchor,
      v_anchor || E'\n'
        || E'    AND (\n'
        || E'      c.slug IS DISTINCT FROM ''elderly-care''\n'
        || E'      OR COALESCE(v_gender_pref, ''any'') = ''any''\n'
        || E'      OR public.provider_gender_matches_preference(p.id, v_gender_pref)\n'
        || E'    )'
    );
  ELSE
    v_anchor := E'  WHERE public.is_phase1_category_slug(c.slug)';
    IF (length(v_new) - length(replace(v_new, v_anchor, ''))) / length(v_anchor) <> 1 THEN
      RAISE EXCEPTION 'elder care: search_marketplace_providers where anchor not found exactly once';
    END IF;
    v_new := replace(
      v_new,
      v_anchor,
      v_anchor || E'\n'
        || E'    AND (\n'
        || E'      c.slug IS DISTINCT FROM ''elderly-care''\n'
        || E'      OR COALESCE(v_gender_pref, ''any'') = ''any''\n'
        || E'      OR public.provider_gender_matches_preference(p.id, v_gender_pref)\n'
        || E'    )'
    );
  END IF;

  IF position('p_caregiver_gender_preference' IN v_new) = 0 THEN
    RAISE EXCEPTION 'elder care: search_marketplace_providers patch did not apply';
  END IF;
  EXECUTE v_new;
  EXECUTE 'DROP FUNCTION IF EXISTS public.search_marketplace_providers(uuid, uuid, text)';
END
$do$;

DO $do$
BEGIN
  IF to_regprocedure('public.search_marketplace_providers(uuid,uuid,text,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.search_marketplace_providers(uuid,uuid,text,text) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.search_marketplace_providers(uuid,uuid,text,text) TO authenticated';
  ELSE
    RAISE WARNING 'elder care: 4-arg search_marketplace_providers was not created';
  END IF;
  IF to_regprocedure('public.search_marketplace_providers(uuid,uuid,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.search_marketplace_providers(uuid,uuid,text) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.search_marketplace_providers(uuid,uuid,text) TO authenticated';
  END IF;
END
$do$;

-- ---------------------------------------------------------------------------
-- create_booking: elder care preference, details, duration, elder snapshot
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_old regprocedure;
  v_def text;
  v_marker constant text := 'p_elder_care_details';
  v_anchor text;
  v_new text;
BEGIN
  IF to_regprocedure(
    'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb)'
  ) IS NOT NULL THEN
    RETURN;
  END IF;

  v_old := 'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb)'::regprocedure;
  v_def := pg_get_functiondef(v_old);
  IF position(v_marker IN v_def) > 0 THEN
    RAISE EXCEPTION 'elder care: create_booking already mentions %', v_marker;
  END IF;

  v_anchor := E'p_babysitting_details jsonb DEFAULT NULL::jsonb)';
  v_new := E'p_babysitting_details jsonb DEFAULT NULL::jsonb, p_elder_care_details jsonb DEFAULT NULL::jsonb)';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking signature anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  v_anchor := E'  v_bs_summary jsonb := \'[]\'::jsonb;\n  v_bs_needs jsonb;\nBEGIN\n';
  v_new := E'  v_bs_summary jsonb := \'[]\'::jsonb;\n  v_bs_needs jsonb;\n'
    || E'  v_ec_details jsonb;\n'
    || E'  v_ec_pref text;\n'
    || E'  v_service_slug text;\n'
    || E'  v_hours numeric;\nBEGIN\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking declaration anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  v_anchor := E'  JOIN public.categories cat ON cat.id = s.category_id\n  WHERE s.id = p_service_id;\n';
  v_new := v_anchor
    || E'\n'
    || E'  SELECT s.slug INTO v_service_slug FROM public.services s WHERE s.id = p_service_id;\n'
    || E'  IF p_elder_care_details IS NOT NULL AND jsonb_typeof(p_elder_care_details) <> ''null''\n'
    || E'     AND v_category_slug IS DISTINCT FROM ''elderly-care'' THEN\n'
    || E'    RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Elder care details are only for elder care.''\n'
    || E'      USING ERRCODE = ''23514'';\n'
    || E'  END IF;\n'
    || E'  IF v_category_slug = ''elderly-care'' THEN\n'
    || E'    IF p_family_member_id IS NULL THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Choose the elder for this booking.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF p_elder_care_details IS NULL OR jsonb_typeof(p_elder_care_details) = ''null'' THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Elder care details are required.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    SELECT n.caregiver_gender_preference, n.normalized\n'
    || E'      INTO v_ec_pref, v_ec_details\n'
    || E'      FROM public.elder_care_details_normalize(p_elder_care_details, v_service_slug) AS n;\n'
    || E'  END IF;\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking category anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  v_anchor := E'  END IF;\n\n  PERFORM pg_advisory_xact_lock(\n';
  v_new := E'  END IF;\n'
    || E'  IF v_category_slug = ''elderly-care'' AND v_ec_details IS NOT NULL THEN\n'
    || E'    v_fingerprint := v_fingerprint || '':ec:'' || md5(\n'
    || E'      COALESCE(v_ec_pref, '''') || ''|'' || COALESCE(v_ec_details::text, '''')\n'
    || E'    );\n'
    || E'  END IF;\n\n  PERFORM pg_advisory_xact_lock(\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking fingerprint anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  v_anchor := E'  IF NOT EXISTS (\n    SELECT 1\n    FROM public.marketplace_eligibility_internal(\n      p_provider_id, p_service_id, v_address, v_mode\n    ) e\n    WHERE e.is_eligible\n  ) THEN\n';
  v_new := E'  IF v_category_slug = ''elderly-care'' THEN\n'
    || E'    IF NOT public.provider_elder_care_nurse_verified(p_provider_id) THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_PROVIDER_INELIGIBLE: This provider cannot offer elder care.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF NOT public.provider_gender_matches_preference(p_provider_id, v_ec_pref) THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_PROVIDER_INELIGIBLE: Caregiver gender does not match your preference.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    v_hours := EXTRACT(EPOCH FROM (p_end_at - p_start_at)) / 3600.0;\n'
    || E'    IF v_service_slug = ''elderly-companionship'' AND v_hours < 2 THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Home nursing visits are at least 2 hours.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    ELSIF v_service_slug = ''elderly-doctor-escort'' AND v_hours < 2 THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Doctor escort visits are at least 2 hours.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    ELSIF v_service_slug = ''elderly-daily-assistance'' AND (v_hours < 4 OR v_hours > 12) THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Daily elder care is 4 to 12 hours.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'  END IF;\n'
    || E'  IF NOT EXISTS (\n    SELECT 1\n    FROM public.marketplace_eligibility_internal(\n      p_provider_id, p_service_id, v_address, v_mode\n    ) e\n    WHERE e.is_eligible\n  ) THEN\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking eligibility anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  v_anchor :=
    E'  IF v_mode = ''in_person'' AND (\n    v_category_slug = ''babysitting''\n    OR (\n      v_category_slug IN (''tutoring'', ''quran'', ''music'', ''languages'')\n';
  v_new :=
    E'  IF v_mode = ''in_person'' AND (\n    v_category_slug IN (''babysitting'', ''elderly-care'')\n    OR (\n      v_category_slug IN (''tutoring'', ''quran'', ''music'', ''languages'')\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking supervision anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  v_anchor := E'      child_count,\n      babysitting_details\n    ) VALUES (\n';
  v_new := E'      child_count,\n      babysitting_details,\n      caregiver_gender_preference,\n      elder_care_details\n    ) VALUES (\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking insert columns anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  v_anchor := E'        ELSE NULL\n      END\n    )\n    RETURNING id INTO v_booking_id;\n    v_created := true;\n\n    IF v_category_slug = ''babysitting'' AND v_bs_children IS NOT NULL THEN\n';
  v_new := E'        ELSE NULL\n      END,\n      CASE WHEN v_category_slug = ''elderly-care'' THEN v_ec_pref ELSE NULL END,\n      CASE WHEN v_category_slug = ''elderly-care'' THEN v_ec_details ELSE NULL END\n    )\n    RETURNING id INTO v_booking_id;\n    v_created := true;\n\n    IF v_category_slug = ''elderly-care'' AND p_family_member_id IS NOT NULL THEN\n'
    || E'      INSERT INTO public.booking_elders (\n'
    || E'        booking_id, family_member_id, full_name, relationship, date_of_birth, gender,\n'
    || E'        allergies, medical_notes, medications, elder_mobility, elder_conditions,\n'
    || E'        doctor_name, doctor_phone, emergency_contact_name, emergency_contact_phone\n'
    || E'      )\n'
    || E'      SELECT v_booking_id, fm.id, fm.full_name, fm.relationship, fm.date_of_birth, fm.gender,\n'
    || E'             fm.allergies, fm.medical_notes, fm.medications, fm.elder_mobility, fm.elder_conditions,\n'
    || E'             fm.doctor_name, fm.doctor_phone, fm.emergency_contact_name, fm.emergency_contact_phone\n'
    || E'        FROM public.family_members fm\n'
    || E'       WHERE fm.id = p_family_member_id;\n'
    || E'    END IF;\n\n    IF v_category_slug = ''babysitting'' AND v_bs_children IS NOT NULL THEN\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: create_booking insert values anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  IF position('p_elder_care_details' IN v_def) = 0 THEN
    RAISE EXCEPTION 'elder care: create_booking signature patch did not apply';
  END IF;

  EXECUTE format('DROP FUNCTION %s', v_old);
  EXECUTE v_def;

  IF to_regprocedure(
    'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb)'
  ) IS NULL THEN
    RAISE EXCEPTION 'elder care: create_booking 19-arg overload missing after patch';
  END IF;
END
$do$;

DO $do$
BEGIN
  IF to_regprocedure(
    'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb)'
  ) IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb) TO authenticated, service_role';
  END IF;
END
$do$;

-- Remove obsolete babysitting-only overload (superseded by the 19-arg implementation).
DROP FUNCTION IF EXISTS public.create_booking(
  uuid,uuid,uuid,timestamptz,timestamptz,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb
);

-- ---------------------------------------------------------------------------
-- Visit report RPCs (lesson-report style access)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.elder_visit_report_json(p_report_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', r.id,
    'booking_id', r.booking_id,
    'family_member_id', r.family_member_id,
    'blood_pressure_systolic', r.blood_pressure_systolic,
    'blood_pressure_diastolic', r.blood_pressure_diastolic,
    'blood_sugar', r.blood_sugar,
    'temperature_c', r.temperature_c,
    'pulse', r.pulse,
    'medications_given', r.medications_given,
    'medications_other', r.medications_other,
    'general_condition', r.general_condition,
    'notes', r.notes,
    'created_at', r.created_at,
    'updated_at', r.updated_at
  )
  FROM public.elder_visit_reports r
  WHERE r.id = p_report_id;
$$;

REVOKE ALL ON FUNCTION public.elder_visit_report_json(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.elder_visit_report_viewer_role(p_booking_id uuid, p_uid uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_b public.bookings%ROWTYPE;
BEGIN
  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF public.has_role(p_uid, 'admin'::public.app_role) THEN
    RETURN 'admin';
  END IF;
  IF v_b.customer_id = p_uid THEN
    RETURN 'customer';
  END IF;
  IF EXISTS (SELECT 1 FROM public.providers p WHERE p.id = v_b.provider_id AND p.profile_id = p_uid) THEN
    RETURN 'provider';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.elder_visit_report_viewer_role(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_elder_visit_report(
  p_booking_id uuid,
  p_blood_pressure_systolic smallint DEFAULT NULL,
  p_blood_pressure_diastolic smallint DEFAULT NULL,
  p_blood_sugar numeric DEFAULT NULL,
  p_temperature_c numeric DEFAULT NULL,
  p_pulse smallint DEFAULT NULL,
  p_medications_given jsonb DEFAULT '[]'::jsonb,
  p_medications_other text DEFAULT NULL,
  p_general_condition text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_b public.bookings%ROWTYPE;
  v_existing public.elder_visit_reports%ROWTYPE;
  v_report_id uuid;
  v_first boolean;
  v_cat text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT c.slug INTO v_cat
    FROM public.services s JOIN public.categories c ON c.id = s.category_id
   WHERE s.id = v_b.service_id;
  IF v_cat IS DISTINCT FROM 'elderly-care' THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_NOT_ELDER_CARE' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.providers p WHERE p.id = v_b.provider_id AND p.profile_id = v_uid
  ) THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_b.status::text NOT IN ('completed', 'completion_requested', 'in_progress') THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_NOT_READY' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_general_condition, '') NOT IN ('stable', 'needs_follow_up', 'needs_doctor') THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_CONDITION_INVALID' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(COALESCE(p_medications_given, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_MEDS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_notes IS NOT NULL AND char_length(p_notes) > 2000 THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_NOTES_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_medications_other IS NOT NULL AND char_length(p_medications_other) > 1000 THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_MEDS_OTHER_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.elder_visit_reports WHERE booking_id = v_b.id FOR UPDATE;
  v_first := NOT FOUND;
  IF NOT v_first AND v_existing.created_at < now() - interval '7 days' THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_EDIT_WINDOW_CLOSED' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.elder_visit_reports AS r (
    booking_id, family_member_id,
    blood_pressure_systolic, blood_pressure_diastolic, blood_sugar, temperature_c, pulse,
    medications_given, medications_other, general_condition, notes, created_by
  ) VALUES (
    v_b.id, v_b.family_member_id,
    p_blood_pressure_systolic, p_blood_pressure_diastolic, p_blood_sugar, p_temperature_c, p_pulse,
    COALESCE(p_medications_given, '[]'::jsonb), NULLIF(btrim(COALESCE(p_medications_other, '')), ''),
    p_general_condition, NULLIF(btrim(COALESCE(p_notes, '')), ''), v_uid
  )
  ON CONFLICT (booking_id) DO UPDATE SET
    blood_pressure_systolic = EXCLUDED.blood_pressure_systolic,
    blood_pressure_diastolic = EXCLUDED.blood_pressure_diastolic,
    blood_sugar = EXCLUDED.blood_sugar,
    temperature_c = EXCLUDED.temperature_c,
    pulse = EXCLUDED.pulse,
    medications_given = EXCLUDED.medications_given,
    medications_other = EXCLUDED.medications_other,
    general_condition = EXCLUDED.general_condition,
    notes = EXCLUDED.notes,
    updated_at = now()
  RETURNING r.id INTO v_report_id;

  IF v_first THEN
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_b.customer_id,
      CASE WHEN p_general_condition = 'needs_doctor' THEN 'elder_visit_report_urgent' ELSE 'elder_visit_report_ready' END,
      'booking',
      CASE WHEN p_general_condition = 'needs_doctor' THEN 'Elder visit report: needs a doctor' ELSE 'Elder visit report is ready' END,
      'See what the nurse recorded during the visit.',
      CASE WHEN p_general_condition = 'needs_doctor' THEN 'Elder visit report: needs a doctor' ELSE 'Elder visit report is ready' END,
      CASE WHEN p_general_condition = 'needs_doctor' THEN 'تقرير الزيارة: يحتاج طبيبا' ELSE 'تقرير الزيارة جاهز' END,
      'See what the nurse recorded during the visit.',
      CASE WHEN p_general_condition = 'needs_doctor'
        THEN 'الحالة تحتاج طبيبا — راجع تقرير الزيارة'
        ELSE 'اطلع على ما سجلته الممرضة أثناء الزيارة' END,
      jsonb_build_object(
        'booking_id', v_b.id,
        'report_id', v_report_id,
        'priority', CASE WHEN p_general_condition = 'needs_doctor' THEN 'high' ELSE 'normal' END
      ),
      '/booking/' || v_b.id::text,
      v_b.id
    );
  END IF;

  RETURN v_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_elder_visit_report(
  uuid, smallint, smallint, numeric, numeric, smallint, jsonb, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_elder_visit_report(
  uuid, smallint, smallint, numeric, numeric, smallint, jsonb, text, text, text
) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_elder_visit_report(p_booking_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_report_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  v_role := public.elder_visit_report_viewer_role(p_booking_id, v_uid);
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'ELDER_VISIT_REPORT_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_report_id FROM public.elder_visit_reports WHERE booking_id = p_booking_id;
  IF v_report_id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN public.elder_visit_report_json(v_report_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_elder_visit_report(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_elder_visit_report(uuid) TO authenticated;

-- Admin «محتاج قرار»: visit reports flagged needs_doctor
DO $do$
DECLARE
  v_def text;
  v_anchor constant text :=
    E'  SELECT ''tutors_missing_teaching_data''::text,\n    (SELECT count(*) FROM public.admin_tutors_missing_teaching_data_ids());\nEND;';
  v_marker constant text := 'elder_visit_reports_needs_doctor';
BEGIN
  v_def := pg_get_functiondef('public.admin_work_queue_counts()'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: admin_work_queue_counts anchor not found exactly once';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    E'  SELECT ''elder_visit_reports_needs_doctor''::text,\n'
    || E'    (SELECT count(*) FROM public.elder_visit_reports r\n'
    || E'      WHERE r.general_condition = ''needs_doctor''\n'
    || E'        AND r.created_at > now() - interval ''30 days'')\n'
    || E'  UNION ALL\n'
    || E'  SELECT ''tutors_missing_teaching_data''::text,\n'
    || E'    (SELECT count(*) FROM public.admin_tutors_missing_teaching_data_ids());\nEND;'
  );
END
$do$;

-- Account deletion scrubs elder health snapshots.
DO $do$
DECLARE
  v_def text;
  v_anchor constant text := E'  WHERE bc.booking_id = b.id\n    AND b.customer_id = p_user_id;\n';
BEGIN
  v_def := pg_get_functiondef('public.anonymize_account(uuid,boolean)'::regprocedure);
  IF position('booking_elders' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: anonymize_account anchor not found exactly once';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    v_anchor
      || E'\n'
      || E'  UPDATE public.booking_elders be\n'
      || E'  SET\n'
      || E'    full_name = v_deleted_label,\n'
      || E'    relationship = ''other'',\n'
      || E'    date_of_birth = NULL,\n'
      || E'    gender = NULL,\n'
      || E'    allergies = NULL,\n'
      || E'    medical_notes = NULL,\n'
      || E'    medications = NULL,\n'
      || E'    elder_mobility = NULL,\n'
      || E'    elder_conditions = NULL,\n'
      || E'    doctor_name = NULL,\n'
      || E'    doctor_phone = NULL,\n'
      || E'    emergency_contact_name = NULL,\n'
      || E'    emergency_contact_phone = NULL\n'
      || E'  FROM public.bookings b\n'
      || E'  WHERE be.booking_id = b.id\n'
      || E'    AND b.customer_id = p_user_id;\n'
  );
END
$do$;

-- Non-elder bookings must not carry elder columns; never clear elder terms on elder care.
DO $do$
DECLARE
  v_def text;
  v_marker constant text := 'elder_care_tg_validate_scope';
  v_bad constant text :=
    E'  ELSE\n'
    || E'    NEW.child_count := 1;\n'
    || E'    NEW.extra_child_price_per_hour := 0;\n'
    || E'    NEW.babysitting_details := NULL;\n'
    || E'    NEW.caregiver_gender_preference := NULL;\n'
    || E'    NEW.elder_care_details := NULL;\n'
    || E'  END IF;\n';
  v_good constant text :=
    E'  ELSIF v_category_slug <> ''elderly-care'' THEN\n'
    || E'    NEW.child_count := 1;\n'
    || E'    NEW.extra_child_price_per_hour := 0;\n'
    || E'    NEW.babysitting_details := NULL;\n'
    || E'  END IF;\n'
    || E'\n'
    || E'  -- elder_care_tg_validate_scope\n'
    || E'  IF v_category_slug IS DISTINCT FROM ''elderly-care'' THEN\n'
    || E'    NEW.caregiver_gender_preference := NULL;\n'
    || E'    NEW.elder_care_details := NULL;\n'
    || E'  END IF;\n';
  v_babysitting_else constant text :=
    E'  ELSE\n'
    || E'    NEW.child_count := 1;\n'
    || E'    NEW.extra_child_price_per_hour := 0;\n'
    || E'    NEW.babysitting_details := NULL;\n'
    || E'  END IF;\n';
BEGIN
  v_def := pg_get_functiondef('public.tg_validate_booking_service()'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(v_bad IN v_def) > 0 THEN
    v_def := replace(v_def, v_bad, v_good);
  ELSIF (length(v_def) - length(replace(v_def, v_babysitting_else, ''))) / length(v_babysitting_else) = 1 THEN
    v_def := replace(v_def, v_babysitting_else, v_good);
  ELSE
    RAISE EXCEPTION 'elder care: tg_validate_booking_service babysitting else anchor not found';
  END IF;
  EXECUTE v_def;
END
$do$;

-- ---------------------------------------------------------------------------
-- Overnight elder package: 12h fixed window (18:00 Cairo → next morning).
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_def text;
  v_marker constant text := 'elderly-overnight-assistance';
  v_anchor constant text :=
    E'            OR (\n'
    || E'              ar.start_time <= c.service_fixed_start_time\n'
    || E'              AND ar.end_time::interval >= c.service_fixed_start_time::interval\n'
    || E'                + make_interval(mins => COALESCE(c.service_duration_min, 0))\n'
    || E'            )\n'
    || E'          )\n'
    || E'      ) AS availability_valid,';
  v_new constant text :=
    E'            OR (\n'
    || E'              ar.start_time <= c.service_fixed_start_time\n'
    || E'              AND ar.end_time::interval >= c.service_fixed_start_time::interval\n'
    || E'                + make_interval(mins => COALESCE(c.service_duration_min, 0))\n'
    || E'            )\n'
    || E'            OR (\n'
    || E'              EXISTS (\n'
    || E'                SELECT 1 FROM public.services s_ov\n'
    || E'                WHERE s_ov.id = c.service_id\n'
    || E'                  AND s_ov.slug = ''elderly-overnight-assistance''\n'
    || E'                  AND c.service_fixed_start_time IS NOT NULL\n'
    || E'                  AND COALESCE(c.service_duration_min, 0) > 0\n'
    || E'                  AND c.service_fixed_start_time::interval\n'
    || E'                    + make_interval(mins => c.service_duration_min) > interval ''24 hours''\n'
    || E'              )\n'
    || E'              AND ar.start_time <= c.service_fixed_start_time\n'
    || E'              AND ar.end_time >= time ''24:00''\n'
    || E'              AND EXISTS (\n'
    || E'                SELECT 1 FROM public.availability_rules ar_m\n'
    || E'                WHERE ar_m.provider_id = c.id\n'
    || E'                  AND ar_m.end_time > ar_m.start_time\n'
    || E'                  AND ar_m.start_time <= time ''00:00''\n'
    || E'                  AND ar_m.end_time >= (\n'
    || E'                    c.service_fixed_start_time::interval\n'
    || E'                      + make_interval(mins => c.service_duration_min)\n'
    || E'                      - interval ''24 hours''\n'
    || E'                  )::time\n'
    || E'              )\n'
    || E'            )\n'
    || E'          )\n'
    || E'      ) AS availability_valid,';
BEGIN
  v_def := pg_get_functiondef('public.marketplace_eligibility_internal(uuid,uuid,uuid,text)'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: marketplace availability anchor not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_new);
END
$do$;

DO $do$
DECLARE
  v_def text;
  v_marker constant text := 'elderly-overnight-assistance';
  v_anchor constant text := E'  IF p_end > v_cairo_day_end THEN\n';
  v_new constant text :=
    E'  IF EXISTS (\n'
    || E'    SELECT 1 FROM public.services s\n'
    || E'    WHERE s.id = p_service_id AND s.slug = ''elderly-overnight-assistance''\n'
    || E'      AND s.fixed_start_time IS NOT NULL\n'
    || E'      AND COALESCE(s.duration_min, 0) > 0\n'
    || E'      AND (p_end - p_start) = make_interval(mins => s.duration_min)\n'
    || E'      AND v_local_start = s.fixed_start_time\n'
    || E'      AND (p_end AT TIME ZONE ''Africa/Cairo'')::date = v_local_date + 1\n'
    || E'      AND (p_end AT TIME ZONE ''Africa/Cairo'')::time = (\n'
    || E'        s.fixed_start_time::interval + make_interval(mins => s.duration_min) - interval ''24 hours''\n'
    || E'      )::time\n'
    || E'  ) THEN\n'
    || E'    IF NOT EXISTS (\n'
    || E'      SELECT 1 FROM public.availability_rules ar\n'
    || E'      WHERE ar.provider_id = p_provider_id AND ar.weekday = v_weekday\n'
    || E'        AND ar.end_time > ar.start_time\n'
    || E'        AND ar.start_time <= v_local_start AND ar.end_time >= time ''24:00''\n'
    || E'    ) OR NOT EXISTS (\n'
    || E'      SELECT 1 FROM public.availability_rules ar\n'
    || E'      WHERE ar.provider_id = p_provider_id\n'
    || E'        AND ar.weekday = ((v_weekday + 1) % 7)::smallint\n'
    || E'        AND ar.end_time > ar.start_time\n'
    || E'        AND ar.start_time <= time ''00:00''\n'
    || E'        AND ar.end_time >= (\n'
    || E'          SELECT (s.fixed_start_time::interval + make_interval(mins => s.duration_min) - interval ''24 hours'')::time\n'
    || E'          FROM public.services s\n'
    || E'          WHERE s.id = p_service_id AND s.slug = ''elderly-overnight-assistance''\n'
    || E'        )\n'
    || E'    ) THEN\n'
    || E'      RAISE EXCEPTION ''This time is outside the provider''''s working hours.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    -- elderly_overnight_scheduling_guards\n'
    || E'    v_local_end := time ''24:00'';\n'
    || E'    IF EXISTS (\n'
    || E'      SELECT 1 FROM public.provider_vacations pv\n'
    || E'      WHERE pv.provider_id = p_provider_id\n'
    || E'        AND (\n'
    || E'          v_local_date BETWEEN pv.start_date AND pv.end_date\n'
    || E'          OR (v_local_date + 1) BETWEEN pv.start_date AND pv.end_date\n'
    || E'        )\n'
    || E'    ) THEN\n'
    || E'      RAISE EXCEPTION ''The provider is unavailable on this date.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF EXISTS (\n'
    || E'      SELECT 1 FROM public.availability_exceptions ae\n'
    || E'      WHERE ae.provider_id = p_provider_id AND ae.is_blocked\n'
    || E'        AND (\n'
    || E'          (\n'
    || E'            v_local_date BETWEEN ae.date AND COALESCE(ae.end_date, ae.date)\n'
    || E'            AND (\n'
    || E'              ae.start_time IS NULL OR ae.end_time IS NULL\n'
    || E'              OR (v_local_start < ae.end_time AND v_local_end > ae.start_time)\n'
    || E'            )\n'
    || E'          )\n'
    || E'          OR (\n'
    || E'            (v_local_date + 1) BETWEEN ae.date AND COALESCE(ae.end_date, ae.date)\n'
    || E'            AND (\n'
    || E'              ae.start_time IS NULL OR ae.end_time IS NULL\n'
    || E'              OR (\n'
    || E'                time ''00:00'' < ae.end_time\n'
    || E'                AND (\n'
    || E'                  SELECT (\n'
    || E'                    s.fixed_start_time::interval\n'
    || E'                    + make_interval(mins => s.duration_min)\n'
    || E'                    - interval ''24 hours''\n'
    || E'                  )::time\n'
    || E'                  FROM public.services s\n'
    || E'                  WHERE s.id = p_service_id\n'
    || E'                ) > ae.start_time\n'
    || E'              )\n'
    || E'            )\n'
    || E'          )\n'
    || E'        )\n'
    || E'    ) THEN\n'
    || E'      RAISE EXCEPTION ''The provider is unavailable during this time.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF EXISTS (\n'
    || E'      SELECT 1 FROM public.bookings b\n'
    || E'      WHERE b.provider_id = p_provider_id\n'
    || E'        AND b.id IS DISTINCT FROM p_exclude_booking_id\n'
    || E'        AND b.status IN (\n'
    || E'          ''pending'',''confirmed'',''on_the_way'',''arrived'',''arrival_confirmed'',''in_progress'',''completion_requested''\n'
    || E'        )\n'
    || E'        AND tstzrange(\n'
    || E'          b.start_at - make_interval(mins => v_provider.buffer_minutes),\n'
    || E'          b.end_at + make_interval(mins => v_provider.buffer_minutes),\n'
    || E'          ''[)''\n'
    || E'        ) && tstzrange(p_start, p_end, ''[)'')\n'
    || E'    ) THEN\n'
    || E'      RAISE EXCEPTION ''This time is too close to another booking for this provider.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    RETURN;\n'
    || E'  END IF;\n'
    || E'\n  IF p_end > v_cairo_day_end THEN\n';
  v_proc regprocedure;
BEGIN
  v_proc := COALESCE(
    to_regprocedure('public.check_booking_slot(uuid,timestamp with time zone,timestamp with time zone,uuid,uuid)'),
    to_regprocedure('public.check_booking_slot(uuid,timestamp with time zone,timestamp with time zone,uuid)')
  );
  IF v_proc IS NULL THEN
    RAISE EXCEPTION 'elder care: check_booking_slot missing';
  END IF;
  v_def := pg_get_functiondef(v_proc);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position('p_service_id uuid DEFAULT NULL' IN v_def) = 0 THEN
    v_def := replace(
      v_def,
      'p_exclude_booking_id uuid DEFAULT NULL',
      'p_exclude_booking_id uuid DEFAULT NULL, p_service_id uuid DEFAULT NULL'
    );
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: check_booking_slot midnight anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);
  EXECUTE format('DROP FUNCTION IF EXISTS %s', v_proc);
  EXECUTE 'DROP FUNCTION IF EXISTS public.check_booking_slot(uuid, timestamptz, timestamptz, uuid)';
  EXECUTE v_def;
END
$do$;

DO $do$
BEGIN
  IF to_regprocedure('public.check_booking_slot(uuid,timestamp with time zone,timestamp with time zone,uuid,uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.check_booking_slot(uuid,timestamp with time zone,timestamp with time zone,uuid,uuid) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.check_booking_slot(uuid,timestamp with time zone,timestamp with time zone,uuid,uuid) TO authenticated, service_role';
  END IF;
END
$do$;

-- Pass service id into slot checks from booking validation paths.
DO $do$
DECLARE
  v_def text;
  v_marker constant text := 'check_booking_slot_slot_service_id';
BEGIN
  v_def := pg_get_functiondef('public.tg_validate_booking_service()'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(E'PERFORM public.check_booking_slot(\n      NEW.provider_id, NEW.start_at, NEW.end_at, NULL\n    );' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      E'PERFORM public.check_booking_slot(\n      NEW.provider_id, NEW.start_at, NEW.end_at, NULL\n    );',
      E'PERFORM public.check_booking_slot(\n      NEW.provider_id, NEW.start_at, NEW.end_at, NULL, NEW.service_id\n    ); -- check_booking_slot_slot_service_id'
    );
  ELSIF position('check_booking_slot(NEW.provider_id, NEW.start_at, NEW.end_at, NULL)' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'check_booking_slot(NEW.provider_id, NEW.start_at, NEW.end_at, NULL)',
      'check_booking_slot(NEW.provider_id, NEW.start_at, NEW.end_at, NULL, NEW.service_id) -- check_booking_slot_slot_service_id'
    );
  ELSIF position('check_booking_slot(NEW.provider_id, NEW.start_at, NEW.end_at)' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'check_booking_slot(NEW.provider_id, NEW.start_at, NEW.end_at)',
      'check_booking_slot(NEW.provider_id, NEW.start_at, NEW.end_at, NULL, NEW.service_id) -- check_booking_slot_slot_service_id'
    );
  ELSE
    RAISE EXCEPTION 'elder care: tg_validate_booking_service check_booking_slot call not found';
  END IF;
  EXECUTE v_def;
END
$do$;

-- Upgrade path when overnight logic returned before vacation/exception/buffer checks.
DO $do$
DECLARE
  v_def text;
  v_proc regprocedure;
  v_old constant text :=
    E'      RAISE EXCEPTION ''This time is outside the provider''''s working hours.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    RETURN;\n'
    || E'  END IF;\n'
    || E'\n  IF p_end > v_cairo_day_end THEN\n';
  v_new constant text :=
    E'      RAISE EXCEPTION ''This time is outside the provider''''s working hours.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    -- elderly_overnight_scheduling_guards\n'
    || E'    v_local_end := time ''24:00'';\n'
    || E'    IF EXISTS (\n'
    || E'      SELECT 1 FROM public.provider_vacations pv\n'
    || E'      WHERE pv.provider_id = p_provider_id\n'
    || E'        AND (\n'
    || E'          v_local_date BETWEEN pv.start_date AND pv.end_date\n'
    || E'          OR (v_local_date + 1) BETWEEN pv.start_date AND pv.end_date\n'
    || E'        )\n'
    || E'    ) THEN\n'
    || E'      RAISE EXCEPTION ''The provider is unavailable on this date.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF EXISTS (\n'
    || E'      SELECT 1 FROM public.availability_exceptions ae\n'
    || E'      WHERE ae.provider_id = p_provider_id AND ae.is_blocked\n'
    || E'        AND (\n'
    || E'          (\n'
    || E'            v_local_date BETWEEN ae.date AND COALESCE(ae.end_date, ae.date)\n'
    || E'            AND (\n'
    || E'              ae.start_time IS NULL OR ae.end_time IS NULL\n'
    || E'              OR (v_local_start < ae.end_time AND v_local_end > ae.start_time)\n'
    || E'            )\n'
    || E'          )\n'
    || E'          OR (\n'
    || E'            (v_local_date + 1) BETWEEN ae.date AND COALESCE(ae.end_date, ae.date)\n'
    || E'            AND (\n'
    || E'              ae.start_time IS NULL OR ae.end_time IS NULL\n'
    || E'              OR (\n'
    || E'                time ''00:00'' < ae.end_time\n'
    || E'                AND (\n'
    || E'                  SELECT (\n'
    || E'                    s.fixed_start_time::interval\n'
    || E'                    + make_interval(mins => s.duration_min)\n'
    || E'                    - interval ''24 hours''\n'
    || E'                  )::time\n'
    || E'                  FROM public.services s\n'
    || E'                  WHERE s.id = p_service_id\n'
    || E'                ) > ae.start_time\n'
    || E'              )\n'
    || E'            )\n'
    || E'          )\n'
    || E'        )\n'
    || E'    ) THEN\n'
    || E'      RAISE EXCEPTION ''The provider is unavailable during this time.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF EXISTS (\n'
    || E'      SELECT 1 FROM public.bookings b\n'
    || E'      WHERE b.provider_id = p_provider_id\n'
    || E'        AND b.id IS DISTINCT FROM p_exclude_booking_id\n'
    || E'        AND b.status IN (\n'
    || E'          ''pending'',''confirmed'',''on_the_way'',''arrived'',''arrival_confirmed'',''in_progress'',''completion_requested''\n'
    || E'        )\n'
    || E'        AND tstzrange(\n'
    || E'          b.start_at - make_interval(mins => v_provider.buffer_minutes),\n'
    || E'          b.end_at + make_interval(mins => v_provider.buffer_minutes),\n'
    || E'          ''[)''\n'
    || E'        ) && tstzrange(p_start, p_end, ''[)'')\n'
    || E'    ) THEN\n'
    || E'      RAISE EXCEPTION ''This time is too close to another booking for this provider.'' USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    RETURN;\n'
    || E'  END IF;\n'
    || E'\n  IF p_end > v_cairo_day_end THEN\n';
BEGIN
  v_proc := to_regprocedure('public.check_booking_slot(uuid,timestamp with time zone,timestamp with time zone,uuid,uuid)');
  IF v_proc IS NULL THEN
    RETURN;
  END IF;
  v_def := pg_get_functiondef(v_proc);
  IF position('elderly_overnight_scheduling_guards' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RETURN;
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;

-- Reschedule acceptance must pass service id for overnight slot validation.
DO $do$
DECLARE
  v_def text;
  v_marker constant text := 'check_booking_slot_reschedule_service_id';
  v_old constant text :=
    'PERFORM public.check_booking_slot(v_booking.provider_id, v_req.proposed_start_at, v_req.proposed_end_at, v_booking.id);';
  v_new constant text :=
    'PERFORM public.check_booking_slot(v_booking.provider_id, v_req.proposed_start_at, v_req.proposed_end_at, v_booking.id, v_booking.service_id); -- check_booking_slot_reschedule_service_id';
  v_procs text[] := ARRAY[
    'public.respond_reschedule(uuid,text,text,timestamptz,timestamptz)',
    'public.admin_resolve_reschedule(uuid,text,text)'
  ];
  v_name text;
BEGIN
  FOREACH v_name IN ARRAY v_procs LOOP
    IF to_regprocedure(v_name) IS NULL THEN
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(v_name::regprocedure);
    IF position(v_marker IN v_def) > 0 THEN
      CONTINUE;
    END IF;
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'elder care: % check_booking_slot call not found', v_name;
    END IF;
    v_def := replace(v_def, v_old, v_new);
    EXECUTE v_def;
  END LOOP;
END
$do$;