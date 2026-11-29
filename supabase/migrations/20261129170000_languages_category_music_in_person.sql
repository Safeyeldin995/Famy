-- «لغات» becomes the fifth customer section, and music becomes at-home only
-- (PO, 29 Nov 2026).
--
-- Languages
-- ---------
-- Language learning by level for kids and adults: conversation, pronunciation,
-- reading and writing. It is not school curriculum. School language tutoring
-- («دروس خصوصية في اللغات», slug language-tutoring) stays hidden under the
-- inactive tutoring category and is untouched.
--
-- Shape, chosen to reuse the Quran/music model with no parallel system:
--   * category  `languages` («لغات»), online allowed, active;
--   * ONE service `language-learning` («تعلم لغات»), requires no curriculum;
--   * one teaching subject per language (`lang_*`), linked to that service;
--   * levels are the shared skill levels (مبتدئ / متوسط / متقدم) and the
--     curriculum is `na`, exactly like Quran and music.
-- One service keeps one price band, one zone row and one promo row for every
-- language, and adding a language later is just a subject row. New `lang_*`
-- subjects are used instead of the school subjects `english`, `french`, ...:
-- those mean "the school subject" under hidden school tutoring, and "Arabic for
-- kids abroad" has no school equivalent.
--
-- Audience: provider_teaching_capabilities.learner_audience = kids | adults |
-- all (default all). A tutor states it per language; matching keeps tutors
-- whose capability fits the learner (a child → kids, the customer → adults).
--
-- Music at home only
-- ------------------
-- categories.online_allowed = false for `music`. Every online path already
-- checks the category flag (marketplace eligibility, booking validation,
-- provider online price), so new online music bookings are refused while old
-- bookings and history stay as they are. Admin can switch it back on from
-- «الإعدادات» → «الفئات» («أونلاين»).
--
-- Every function that lists the teaching categories ('tutoring', 'quran',
-- 'music') is re-derived from its current definition with 'languages' added
-- (done in place below, asserting each one actually changed).

-- 1. Category + service ------------------------------------------------------

INSERT INTO public.categories (slug, name_en, name_ar, icon, sort_order, is_active, online_allowed)
VALUES ('languages', 'Languages', 'لغات', 'languages', 8, true, true)
ON CONFLICT (slug) DO UPDATE
  SET name_en = EXCLUDED.name_en,
      name_ar = EXCLUDED.name_ar,
      icon = EXCLUDED.icon,
      sort_order = EXCLUDED.sort_order,
      is_active = true,
      online_allowed = true,
      updated_at = now();

UPDATE public.categories SET sort_order = 9, updated_at = now()
 WHERE slug = 'pet-care' AND sort_order < 9;

INSERT INTO public.services (
  category_id, slug, name_en, name_ar, base_price, duration_min, pricing_model,
  is_active, minimum_price, maximum_price, provider_pricing_allowed,
  allowed_session_durations, requires_teaching_curriculum, online_allowed
)
-- Same price band and durations as Quran lessons (fallbacks for a fresh database).
SELECT c.id, 'language-learning', 'Language learning', 'تعلم لغات',
       COALESCE(q.base_price, 0), COALESCE(q.duration_min, 60), COALESCE(q.pricing_model, 'hourly'),
       true, COALESCE(q.minimum_price, 150), COALESCE(q.maximum_price, 500),
       COALESCE(q.provider_pricing_allowed, false),
       COALESCE(q.allowed_session_durations, ARRAY[45, 60, 90]), false, true
  FROM public.categories c
  LEFT JOIN public.services q ON q.slug = 'quran-lessons'
 WHERE c.slug = 'languages'
ON CONFLICT (slug) DO UPDATE
  SET category_id = EXCLUDED.category_id,
      name_en = EXCLUDED.name_en,
      name_ar = EXCLUDED.name_ar,
      requires_teaching_curriculum = false,
      online_allowed = true,
      is_active = true,
      updated_at = now();

-- 2. Subjects (one per language) and skill levels ----------------------------

INSERT INTO public.teaching_subjects (code, name_en, name_ar, max_session_duration_min, is_active, sort_order)
VALUES
  ('lang_english',       'English',                     'إنجليزي',                 90, true, 201),
  ('lang_arabic_abroad', 'Arabic for kids abroad',      'عربي للأطفال برا مصر',   90, true, 202),
  ('lang_french',        'French',                      'فرنساوي',                 90, true, 203),
  ('lang_german',        'German',                      'ألماني',                  90, true, 204),
  ('lang_italian',       'Italian',                     'إيطالي',                  90, true, 205),
  ('lang_spanish',       'Spanish',                     'إسباني',                  90, true, 206),
  ('lang_chinese',       'Chinese',                     'صيني',                    90, true, 207),
  ('lang_korean',        'Korean',                      'كوري',                    90, true, 208),
  ('lang_turkish',       'Turkish',                     'تركي',                    90, true, 209)
ON CONFLICT (code) DO UPDATE
  SET name_en = EXCLUDED.name_en,
      name_ar = EXCLUDED.name_ar,
      max_session_duration_min = EXCLUDED.max_session_duration_min,
      is_active = true,
      sort_order = EXCLUDED.sort_order,
      updated_at = now();

INSERT INTO public.teaching_subject_services (subject_id, service_id)
SELECT ts.id, s.id
  FROM public.teaching_subjects ts
  JOIN public.services s ON s.slug = 'language-learning'
 WHERE ts.code LIKE 'lang\_%'
ON CONFLICT DO NOTHING;

INSERT INTO public.service_teaching_levels (service_id, level_id)
SELECT s.id, l.id
  FROM public.services s
  JOIN public.teaching_levels l ON l.code IN ('skill_beginner', 'skill_intermediate', 'skill_advanced')
 WHERE s.slug = 'language-learning'
ON CONFLICT DO NOTHING;

-- At home: same zones as Quran. Promo codes scoped to Quran also cover languages.
INSERT INTO public.zone_services (zone_id, service_id)
SELECT z.zone_id, ns.id
  FROM public.zone_services z
  JOIN public.services qs ON qs.id = z.service_id AND qs.slug = 'quran-lessons'
  CROSS JOIN public.services ns
 WHERE ns.slug = 'language-learning'
   AND NOT EXISTS (
     SELECT 1 FROM public.zone_services x WHERE x.zone_id = z.zone_id AND x.service_id = ns.id
   );

INSERT INTO public.promo_code_categories (promo_code_id, category_id)
SELECT pcc.promo_code_id, nc.id
  FROM public.promo_code_categories pcc
  JOIN public.categories qc ON qc.id = pcc.category_id AND qc.slug = 'quran'
  CROSS JOIN public.categories nc
 WHERE nc.slug = 'languages'
ON CONFLICT DO NOTHING;

-- 3. Music: at home only (switchable from admin) -----------------------------

UPDATE public.categories
   SET online_allowed = false, updated_at = now()
 WHERE slug = 'music' AND online_allowed;

-- 4. Launch offers cover languages -------------------------------------------

UPDATE public.settings
   SET value = jsonb_set(value, '{category_slugs}', (value->'category_slugs') || '["languages"]'::jsonb),
       updated_at = now()
 WHERE key IN ('launch_commission', 'first_lesson_guarantee')
   AND jsonb_typeof(value->'category_slugs') = 'array'
   AND NOT (value->'category_slugs') ? 'languages';

-- 5. Audience per capability -------------------------------------------------

ALTER TABLE public.provider_teaching_capabilities
  ADD COLUMN IF NOT EXISTS learner_audience text NOT NULL DEFAULT 'all';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'provider_teaching_capabilities_learner_audience_check'
  ) THEN
    ALTER TABLE public.provider_teaching_capabilities
      ADD CONSTRAINT provider_teaching_capabilities_learner_audience_check
      CHECK (learner_audience IN ('kids', 'adults', 'all'));
  END IF;
END $$;

COMMENT ON COLUMN public.provider_teaching_capabilities.learner_audience IS
  'Who the tutor teaches with this capability: kids, adults or all. Used for languages.';

-- Reads on this table are column-scoped; the audience is public card data like the level.
GRANT SELECT (learner_audience) ON public.provider_teaching_capabilities TO anon, authenticated;

-- A new level for a language the tutor already teaches keeps that language's
-- audience (the audience is stated per language, not per level).
CREATE OR REPLACE FUNCTION public.tg_capability_inherit_audience()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.learner_audience = 'all' THEN
    NEW.learner_audience := COALESCE(
      (SELECT c.learner_audience
         FROM public.provider_teaching_capabilities c
        WHERE c.provider_id = NEW.provider_id
          AND c.service_id = NEW.service_id
          AND c.subject_id = NEW.subject_id
        ORDER BY c.updated_at DESC NULLS LAST
        LIMIT 1),
      NEW.learner_audience
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_capability_inherit_audience() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_capability_inherit_audience ON public.provider_teaching_capabilities;
CREATE TRIGGER trg_capability_inherit_audience
  BEFORE INSERT ON public.provider_teaching_capabilities
  FOR EACH ROW EXECUTE FUNCTION public.tg_capability_inherit_audience();

-- The tutor sets the audience for one language (service + subject) at once.
-- No re-review: it narrows who sees the tutor, it does not change price or subject.
CREATE OR REPLACE FUNCTION public.provider_set_teaching_audience(
  p_service_id uuid,
  p_subject_id uuid,
  p_audience text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider_id uuid;
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_audience IS NULL OR p_audience NOT IN ('kids', 'adults', 'all') THEN
    RAISE EXCEPTION 'TEACHING_AUDIENCE_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT p.id INTO v_provider_id FROM public.providers p WHERE p.profile_id = auth.uid();
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'PROVIDER_NOT_FOUND' USING ERRCODE = '42501';
  END IF;

  UPDATE public.provider_teaching_capabilities c
     SET learner_audience = p_audience,
         updated_at = now()
   WHERE c.provider_id = v_provider_id
     AND c.service_id = p_service_id
     AND c.subject_id = p_subject_id
     AND c.learner_audience IS DISTINCT FROM p_audience;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.provider_set_teaching_audience(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_set_teaching_audience(uuid, uuid, text) TO authenticated;

-- 6. Matching filters by audience --------------------------------------------
-- Re-derived from the latest definition (20261126160000); only p_audience is new.

DROP FUNCTION IF EXISTS public.match_tutors_for_student(uuid, uuid, uuid, uuid, text, uuid);

CREATE OR REPLACE FUNCTION public.match_tutors_for_student(
  p_service_id uuid,
  p_subject_id uuid DEFAULT NULL::uuid,
  p_curriculum_id uuid DEFAULT NULL::uuid,
  p_level_id uuid DEFAULT NULL::uuid,
  p_service_mode text DEFAULT 'online'::text,
  p_address_id uuid DEFAULT NULL::uuid,
  p_audience text DEFAULT NULL::text
)
RETURNS TABLE(provider_id uuid, capability_id uuid, subject_id uuid, curriculum_id uuid, level_id uuid, session_duration_min integer, session_price numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_mode text := COALESCE(NULLIF(btrim(lower(p_service_mode)), ''), 'online');
  v_audience text := NULLIF(btrim(lower(p_audience)), '');
BEGIN
  IF p_service_id IS NULL THEN
    RETURN;
  END IF;
  IF v_mode NOT IN ('online', 'in_person') THEN
    RAISE EXCEPTION 'MATCH_INVALID_MODE' USING ERRCODE = '22023';
  END IF;
  IF v_audience IS NOT NULL AND v_audience NOT IN ('kids', 'adults') THEN
    RAISE EXCEPTION 'MATCH_INVALID_AUDIENCE' USING ERRCODE = '22023';
  END IF;
  -- An address is only used for in-person coverage, and only the owner's own address.
  IF p_address_id IS NOT NULL AND (
    auth.uid() IS NULL
    OR NOT EXISTS (SELECT 1 FROM public.addresses a WHERE a.id = p_address_id AND a.user_id = auth.uid())
  ) THEN
    RAISE EXCEPTION 'MATCH_INVALID_ADDRESS' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT DISTINCT ON (c.provider_id)
         c.provider_id,
         c.id,
         c.subject_id,
         c.curriculum_id,
         c.level_id,
         c.session_duration_min,
         CASE WHEN v_mode = 'online'
           THEN COALESCE(c.online_session_price, c.session_price::numeric)
           ELSE c.session_price::numeric
         END AS session_price
    FROM public.provider_teaching_capabilities c
   WHERE c.service_id = p_service_id
     AND c.status = 'approved'
     AND (p_subject_id IS NULL OR c.subject_id = p_subject_id)
     AND (p_curriculum_id IS NULL OR c.curriculum_id = p_curriculum_id)
     AND (p_level_id IS NULL OR c.level_id = p_level_id)
     AND (v_audience IS NULL OR c.learner_audience IN (v_audience, 'all'))
     AND NOT public.provider_cash_debt_blocked_core(c.provider_id)
     AND EXISTS (
       SELECT 1
         FROM public.marketplace_eligibility_internal(c.provider_id, p_service_id, p_address_id, v_mode) e
        WHERE e.is_eligible
     )
   ORDER BY c.provider_id, session_price ASC, c.session_duration_min ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.match_tutors_for_student(uuid, uuid, uuid, uuid, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_tutors_for_student(uuid, uuid, uuid, uuid, text, uuid, text)
  TO anon, authenticated, service_role;

-- 7. Teaching-category lists gain 'languages' --------------------------------
-- Each function below is re-created from its CURRENT definition with only the
-- category list extended. The migration fails if a list is not found, so a
-- function rewritten in the meantime is never silently skipped.

DO $$
DECLARE
  v_fn regprocedure;
  v_def text;
  v_new text;
  v_fns regprocedure[] := ARRAY[
    'public.assert_tutoring_capability(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz)'::regprocedure,
    'public.create_booking(uuid,uuid,uuid,timestamptz,timestamptz,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text)'::regprocedure,
    'public.famy_campaign_audience(text)'::regprocedure,
    'public.guest_search_online_tutors(uuid)'::regprocedure,
    'public.is_phase1_category_slug(text)'::regprocedure,
    'public.marketplace_eligibility_internal(uuid,uuid,uuid,text)'::regprocedure,
    'public.provider_onboarding_submittable(uuid)'::regprocedure,
    'public.provider_request_service(uuid,jsonb,uuid)'::regprocedure,
    'public.provider_set_online_service_price(uuid,numeric)'::regprocedure,
    'public.provider_upsert_teaching_capability(uuid,uuid,uuid,uuid,integer,integer,uuid)'::regprocedure,
    'public.public_provider_trust_stats(uuid[])'::regprocedure,
    'public.tg_guard_provider_services()'::regprocedure,
    'public.tg_validate_booking_service()'::regprocedure
  ];
BEGIN
  FOREACH v_fn IN ARRAY v_fns LOOP
    v_def := pg_get_functiondef(v_fn);
    v_new := replace(v_def, '''tutoring'', ''quran'', ''music'')', '''tutoring'', ''quran'', ''music'', ''languages'')');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'languages migration: no teaching category list found in %', v_fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END $$;
