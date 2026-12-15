-- #894 section B (server): elder care nurse vs companion.
--
-- 1. Companion price range per hour, stored in public.settings under
--    'elder_care_companion_price_range' ({"min": 100, "max": 200}, EGP/hour,
--    Product Owner decision 2026-12-15). Admins change it like any other
--    setting (settings_admin_update RLS); a trigger validates the shape.
--    Nurses keep the existing per-service range (services.minimum_price /
--    maximum_price). No new nurse range is introduced.
-- 2. public.provider_price_bounds(provider, service) returns the range that
--    applies to one provider for one service: the companion range for a
--    companion on an hourly elder-care service, the service range otherwise.
--    Every server check that compared a provider's in-person price with
--    services.minimum_price / maximum_price now uses it (save trigger,
--    onboarding checks, service request, price change request and review,
--    marketplace eligibility, booking validation). For every non-companion
--    case the result is identical to before.
-- 3. bookings.needs_nursing: set from elder_care_details.needs_nursing on new
--    elder-care bookings (false when not sent). Historic rows stay NULL; no
--    row is rewritten. A booking that needs nursing cannot go to a companion.
-- 4. elder_care_allow_companions is NOT changed here; it is turned on in a
--    later migration once the provider UI shows the companion range.
--
-- No change to commission, payouts, historic bookings or provider status.
-- Safe to re-run: CREATE OR REPLACE, IF NOT EXISTS, ON CONFLICT, and the
-- function patches skip when already applied.

-- ---------------------------------------------------------------------------
-- 1. Companion price range setting
-- ---------------------------------------------------------------------------
INSERT INTO public.settings (key, value)
VALUES ('elder_care_companion_price_range', '{"min": 100, "max": 200}'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.tg_validate_settings_elder_care_price_range()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_min numeric;
  v_max numeric;
BEGIN
  IF NEW.key IS DISTINCT FROM 'elder_care_companion_price_range' THEN
    RETURN NEW;
  END IF;
  IF jsonb_typeof(NEW.value) IS DISTINCT FROM 'object'
     OR jsonb_typeof(NEW.value->'min') IS DISTINCT FROM 'number'
     OR jsonb_typeof(NEW.value->'max') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'elder_care_companion_price_range must be {"min": number, "max": number}.'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(NEW.value) k WHERE k NOT IN ('min', 'max')) THEN
    RAISE EXCEPTION 'elder_care_companion_price_range accepts only min and max.'
      USING ERRCODE = '23514';
  END IF;
  v_min := (NEW.value->>'min')::numeric;
  v_max := (NEW.value->>'max')::numeric;
  IF v_min <= 0 OR v_max > 100000 OR v_min >= v_max THEN
    RAISE EXCEPTION 'elder_care_companion_price_range needs 0 < min < max <= 100000.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_validate_settings_elder_care_price_range()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tg_validate_settings_elder_care_price_range ON public.settings;
CREATE TRIGGER tg_validate_settings_elder_care_price_range
  BEFORE INSERT OR UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.tg_validate_settings_elder_care_price_range();

CREATE OR REPLACE FUNCTION public.elder_care_companion_price_range(
  OUT min_price numeric,
  OUT max_price numeric
)
RETURNS record
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE((SELECT (value->>'min')::numeric FROM public.settings
                    WHERE key = 'elder_care_companion_price_range'), 100),
         COALESCE((SELECT (value->>'max')::numeric FROM public.settings
                    WHERE key = 'elder_care_companion_price_range'), 200);
$function$;

REVOKE ALL ON FUNCTION public.elder_care_companion_price_range() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.elder_care_companion_price_range() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Price bounds for one provider and one service
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provider_is_companion_priced(p_provider_id uuid, p_service_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.services s
      JOIN public.categories c ON c.id = s.category_id
      JOIN public.providers p ON p.id = p_provider_id
     WHERE s.id = p_service_id
       AND c.slug = 'elderly-care'
       AND s.pricing_model = 'hourly'
       AND p.care_type = 'companion'::public.provider_care_type
  );
$function$;

REVOKE ALL ON FUNCTION public.provider_is_companion_priced(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provider_is_companion_priced(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.provider_price_bounds(
  p_provider_id uuid,
  p_service_id uuid,
  OUT min_price numeric,
  OUT max_price numeric
)
RETURNS record
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF public.provider_is_companion_priced(p_provider_id, p_service_id) THEN
    SELECT r.min_price, r.max_price INTO min_price, max_price
      FROM public.elder_care_companion_price_range() r;
    RETURN;
  END IF;
  SELECT s.minimum_price, s.maximum_price INTO min_price, max_price
    FROM public.services s
   WHERE s.id = p_service_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_price_bounds(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provider_price_bounds(uuid, uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.provider_price_bounds(uuid, uuid) IS
  'Allowed in-person price range for a provider on a service: companion range from settings for a companion on an hourly elder-care service, otherwise services.minimum_price/maximum_price.';

-- Save-time check on provider_services.price_override (same trigger as before,
-- now type aware; companions get their own error code with the range).
CREATE OR REPLACE FUNCTION public.tg_validate_provider_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_service RECORD;
  v_min numeric;
  v_max numeric;
BEGIN
  IF NEW.price_override IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_service FROM public.services WHERE id = NEW.service_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NOT v_service.provider_pricing_allowed THEN
    RAISE EXCEPTION 'This service does not allow provider-set pricing.' USING ERRCODE = '23514';
  END IF;

  SELECT b.min_price, b.max_price INTO v_min, v_max
    FROM public.provider_price_bounds(NEW.provider_id, NEW.service_id) b;

  IF public.provider_is_companion_priced(NEW.provider_id, NEW.service_id)
     AND (NEW.price_override < v_min OR NEW.price_override > v_max) THEN
    RAISE EXCEPTION 'ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=% max=%',
      trim_scale(v_min), trim_scale(v_max)
      USING ERRCODE = '23514';
  END IF;

  IF v_min IS NOT NULL AND NEW.price_override < v_min THEN
    RAISE EXCEPTION 'Price is below the minimum allowed for this service.' USING ERRCODE = '23514';
  END IF;
  IF v_max IS NOT NULL AND NEW.price_override > v_max THEN
    RAISE EXCEPTION 'Price is above the maximum allowed for this service.' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

-- Patch every other in-person price check to use provider_price_bounds.
-- Text replacement on the live definition (same approach as
-- 20261206130000_elder_care_part_a.sql); each patch must apply at least once
-- unless the function already uses provider_price_bounds.
DO $$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('public.tg_validate_booking_service()', 'v_service.minimum_price', '(public.provider_price_bounds(NEW.provider_id, NEW.service_id)).min_price'),
      ('public.tg_validate_booking_service()', 'v_service.maximum_price', '(public.provider_price_bounds(NEW.provider_id, NEW.service_id)).max_price'),
      ('public.provider_request_service(uuid,jsonb,uuid)', 'v_service.minimum_price', '(public.provider_price_bounds(v_provider.id, p_service_id)).min_price'),
      ('public.provider_request_service(uuid,jsonb,uuid)', 'v_service.maximum_price', '(public.provider_price_bounds(v_provider.id, p_service_id)).max_price'),
      ('public.provider_request_price_change(uuid,numeric)',
       'IF v_service.minimum_price IS NOT NULL AND v_price < v_service.minimum_price THEN',
       E'IF public.provider_is_companion_priced(v_provider.id, p_service_id)\n'
       || E'     AND (v_price < (public.elder_care_companion_price_range()).min_price\n'
       || E'          OR v_price > (public.elder_care_companion_price_range()).max_price) THEN\n'
       || E'    RAISE EXCEPTION ''ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=% max=%'',\n'
       || E'      trim_scale((public.elder_care_companion_price_range()).min_price),\n'
       || E'      trim_scale((public.elder_care_companion_price_range()).max_price)\n'
       || E'      USING ERRCODE = ''23514'';\n'
       || E'  END IF;\n'
       || E'  IF v_service.minimum_price IS NOT NULL AND v_price < v_service.minimum_price THEN'),
      ('public.provider_request_price_change(uuid,numeric)', 'v_service.minimum_price', '(public.provider_price_bounds(v_provider.id, p_service_id)).min_price'),
      ('public.provider_request_price_change(uuid,numeric)', 'v_service.maximum_price', '(public.provider_price_bounds(v_provider.id, p_service_id)).max_price'),
      ('public.admin_review_price_change(uuid,text,text)', 'v_service.minimum_price', '(public.provider_price_bounds(v_ps.provider_id, v_ps.service_id)).min_price'),
      ('public.admin_review_price_change(uuid,text,text)', 'v_service.maximum_price', '(public.provider_price_bounds(v_ps.provider_id, v_ps.service_id)).max_price'),
      ('public.provider_onboarding_completion(uuid)', 's.minimum_price', '(public.provider_price_bounds(p_provider_id, s.id)).min_price'),
      ('public.provider_onboarding_completion(uuid)', 's.maximum_price', '(public.provider_price_bounds(p_provider_id, s.id)).max_price'),
      ('public.provider_onboarding_submittable(uuid)', 's.minimum_price', '(public.provider_price_bounds(p_provider_id, s.id)).min_price'),
      ('public.provider_onboarding_submittable(uuid)', 's.maximum_price', '(public.provider_price_bounds(p_provider_id, s.id)).max_price'),
      ('public.marketplace_eligibility_internal(uuid,uuid,uuid,text)', E's.minimum_price,\n', E'(public.provider_price_bounds(p.id, s.id)).min_price AS minimum_price,\n'),
      ('public.marketplace_eligibility_internal(uuid,uuid,uuid,text)', E's.maximum_price,\n', E'(public.provider_price_bounds(p.id, s.id)).max_price AS maximum_price,\n'),
      ('public.marketplace_eligibility_internal(uuid,uuid,uuid,text)', 's.minimum_price', '(public.provider_price_bounds(p.id, s.id)).min_price'),
      ('public.marketplace_eligibility_internal(uuid,uuid,uuid,text)', 's.maximum_price', '(public.provider_price_bounds(p.id, s.id)).max_price')
    ) AS t(fn, old_text, new_text)
  LOOP
    v_def := pg_get_functiondef(r.fn::regprocedure);
    -- Some live bodies use CRLF line endings: match the anchor either way.
    IF position(r.old_text IN v_def) = 0
       AND position(E'\n' IN r.old_text) > 0
       AND position(replace(r.old_text, E'\n', E'\r\n') IN v_def) > 0 THEN
      r.old_text := replace(r.old_text, E'\n', E'\r\n');
      r.new_text := replace(r.new_text, E'\n', E'\r\n');
    END IF;
    IF position(r.old_text IN v_def) = 0 THEN
      IF position('provider_price_bounds' IN v_def) > 0 THEN
        CONTINUE; -- already patched (re-run)
      END IF;
      RAISE EXCEPTION '894 companion: anchor % not found in %', r.old_text, r.fn;
    END IF;
    v_new := replace(v_def, r.old_text, r.new_text);
    EXECUTE v_new;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. needs_nursing on elder-care bookings
-- ---------------------------------------------------------------------------
-- elder_care_details accepts an optional boolean needs_nursing and keeps it.
DO $$
DECLARE
  v_fn regprocedure := 'public.elder_care_details_normalize(jsonb,text)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_keys_old constant text := $k$WHERE k NOT IN ('tasks', 'home_presence', 'address_access', 'caregiver_gender_preference')$k$;
  v_keys_new constant text := $k$WHERE k NOT IN ('tasks', 'home_presence', 'address_access', 'caregiver_gender_preference', 'needs_nursing')$k$;
  v_check_old constant text := E'  caregiver_gender_preference := NULLIF(';
  v_check_new constant text :=
       E'  IF p_details ? ''needs_nursing''\n'
    || E'     AND jsonb_typeof(p_details->''needs_nursing'') <> ''boolean'' THEN\n'
    || E'    RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Invalid elder care details.'' USING ERRCODE = ''23514'';\n'
    || E'  END IF;\n\n'
    || E'  caregiver_gender_preference := NULLIF(';
  v_out_old constant text := E'    ''address_access'', v_access\n  );';
  v_out_new constant text :=
       E'    ''address_access'', v_access\n  ) || CASE WHEN p_details ? ''needs_nursing''\n'
    || E'    THEN jsonb_build_object(''needs_nursing'', (p_details->>''needs_nursing'')::boolean)\n'
    || E'    ELSE ''{}''::jsonb END;';
BEGIN
  IF position('needs_nursing' IN v_def) > 0 THEN
    RETURN; -- already patched
  END IF;
  -- Tolerate a CRLF live body: anchors below use LF.
  v_def := replace(v_def, E'\r\n', E'\n');
  IF (length(v_def) - length(replace(v_def, v_keys_old, ''))) / length(v_keys_old) <> 1
     OR (length(v_def) - length(replace(v_def, v_check_old, ''))) / length(v_check_old) <> 1
     OR (length(v_def) - length(replace(v_def, v_out_old, ''))) / length(v_out_old) <> 1 THEN
    RAISE EXCEPTION '894 companion: elder_care_details_normalize anchors not found exactly once';
  END IF;
  v_def := replace(v_def, v_keys_old, v_keys_new);
  v_def := replace(v_def, v_check_old, v_check_new);
  v_def := replace(v_def, v_out_old, v_out_new);
  EXECUTE v_def;
END;
$$;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS needs_nursing boolean;

COMMENT ON COLUMN public.bookings.needs_nursing IS
  'Elder care: the customer said the case needs nursing (nurses only). NULL for non-elder and pre-#894 bookings.';

CREATE OR REPLACE FUNCTION public.tg_elder_care_needs_nursing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_elder boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.needs_nursing IS DISTINCT FROM OLD.needs_nursing THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Elder care booking details cannot change.'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.provider_id IS NOT DISTINCT FROM OLD.provider_id THEN
      RETURN NEW;
    END IF;
  ELSE
    SELECT c.slug = 'elderly-care' INTO v_is_elder
      FROM public.services s
      JOIN public.categories c ON c.id = s.category_id
     WHERE s.id = NEW.service_id;
    IF v_is_elder IS NOT TRUE THEN
      NEW.needs_nursing := NULL;
      RETURN NEW;
    END IF;
    NEW.needs_nursing := COALESCE((NEW.elder_care_details->>'needs_nursing')::boolean, false);
  END IF;

  IF NEW.needs_nursing IS TRUE
     AND EXISTS (
       SELECT 1 FROM public.providers p
        WHERE p.id = NEW.provider_id
          AND p.care_type = 'companion'::public.provider_care_type
     ) THEN
    RAISE EXCEPTION 'BOOKING_NURSE_REQUIRED: This booking needs a nurse.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_elder_care_needs_nursing() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_elder_care_needs_nursing ON public.bookings;
CREATE TRIGGER trg_elder_care_needs_nursing
  BEFORE INSERT OR UPDATE OF provider_id, needs_nursing ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.tg_elder_care_needs_nursing();

-- ---------------------------------------------------------------------------
-- Elder-care eligibility: nursing documents only for nurses (#897/#899).
-- provider_elder_care_nurse_verified gates elder-care services, matching and
-- booking. Part A demanded the nursing card and qualification from companions
-- too, which would block every companion. A companion now needs: gender,
-- approved required (identity) documents, and companions enabled. The
-- licensed badge stays nurse-only.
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
         (
           p.care_type = 'nurse'::public.provider_care_type
           AND EXISTS (
             SELECT 1 FROM public.provider_documents pd
              WHERE pd.provider_id = p_provider_id
                AND pd.type = 'nursing_syndicate_card'
                AND pd.status = 'approved'
           )
           AND EXISTS (
             SELECT 1 FROM public.provider_documents pd
              WHERE pd.provider_id = p_provider_id
                AND pd.type = 'nursing_qualification'
                AND pd.status = 'approved'
           )
         )
         OR (
           p.care_type = 'companion'::public.provider_care_type
           AND public.elder_care_allow_companions()
         )
       )
    )
    AND public.provider_required_documents_approved(p_provider_id);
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
  SELECT EXISTS (
           SELECT 1 FROM public.providers p
            WHERE p.id = p_provider_id
              AND p.care_type = 'nurse'::public.provider_care_type
         )
     AND public.provider_elder_care_nurse_verified(p_provider_id);
$$;

REVOKE ALL ON FUNCTION public.provider_elder_care_licensed_badge(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.provider_elder_care_licensed_badge(uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Changing care type keeps an approved provider's elder-care price valid.
--    An approved provider cannot switch nurse <-> companion while an hourly
--    elder-care price is outside the new type's range (they would silently
--    drop out of search). Drafts can switch freely; onboarding checks flag
--    the price until it is fixed. Otherwise unchanged from part A.
-- ---------------------------------------------------------------------------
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

REVOKE ALL ON FUNCTION public.provider_set_elder_care_terms(public.provider_care_type, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_set_elder_care_terms(public.provider_care_type, text[]) TO authenticated;
