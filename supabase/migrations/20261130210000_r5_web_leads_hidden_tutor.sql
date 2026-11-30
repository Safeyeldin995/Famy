-- Audit round 5 (website), the PO's two decisions:
--   #727  «بلغني»: visitors leave a mobile number for at-home services
--         (babysitting, music, at-home lessons) until the app is on the stores.
--   Test tutor: the PO's own test provider account is hidden from the public
--         directory and from matching, without touching the account itself.
--
-- Re-runnable. Functions changed in place (from pg_get_functiondef) assert that
-- each anchor is found exactly once and skip the change when it is already there.
-- Their latest definitions on main:
--   guest_search_online_tutors, guest_search_marketplace_providers,
--   search_marketplace_providers  20261128130000 (four doors) and earlier
--   match_tutors_for_student      20261129170000_languages_category_music_in_person.sql

-- ===========================================================================
-- Hidden from public discovery
-- ===========================================================================
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS hidden_from_public boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.providers.hidden_from_public IS
  'Hidden from directory, search and matching (test accounts). The profile still works by direct link for signed-in users, and booking rules are unchanged.';

-- True when this provider must not appear in lists for the current viewer.
-- The provider and admins still see it, so tests keep working.
CREATE OR REPLACE FUNCTION public.provider_hidden_from_discovery(p_provider_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE((
    SELECT p.hidden_from_public
           AND NOT (
             auth.uid() IS NOT NULL
             AND (p.profile_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
           )
      FROM public.providers p
     WHERE p.id = p_provider_id
  ), false);
$$;
REVOKE ALL ON FUNCTION public.provider_hidden_from_discovery(uuid) FROM PUBLIC, anon, authenticated;

-- Only admins (or system code) change the flag; a provider can't unhide themself.
CREATE OR REPLACE FUNCTION public.tg_guard_provider_hidden_from_public()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.hidden_from_public IS DISTINCT FROM OLD.hidden_from_public
     AND current_user IN ('authenticated', 'anon')
     AND (auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'PROVIDER_HIDDEN_ADMIN_ONLY: Only Famy can change this' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_guard_provider_hidden_from_public() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_provider_hidden_from_public ON public.providers;
CREATE TRIGGER trg_guard_provider_hidden_from_public
  BEFORE UPDATE OF hidden_from_public ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_provider_hidden_from_public();

-- The listing and matching functions skip hidden providers.
DO $do$
DECLARE
  v_item record;
  v_def text;
  v_marker constant text := 'provider_hidden_from_discovery';
BEGIN
  FOR v_item IN
    SELECT * FROM (VALUES
      ('public.guest_search_online_tutors(uuid)',
       'AND NOT public.provider_cash_debt_blocked_core(p.id)'),
      ('public.guest_search_marketplace_providers(uuid,uuid)',
       'AND NOT public.provider_cash_debt_blocked_core(p.id)'),
      ('public.search_marketplace_providers(uuid,uuid,text)',
       'AND NOT public.provider_cash_debt_blocked_core(p.id)'),
      ('public.match_tutors_for_student(uuid,uuid,uuid,uuid,text,uuid,text)',
       'AND NOT public.provider_cash_debt_blocked_core(c.provider_id)')
    ) AS t(fn, anchor)
  LOOP
    v_def := pg_get_functiondef(v_item.fn::regprocedure);
    CONTINUE WHEN position(v_marker IN v_def) > 0;
    IF (length(v_def) - length(replace(v_def, v_item.anchor, ''))) / length(v_item.anchor) <> 1 THEN
      RAISE EXCEPTION 'r5 web: anchor not found exactly once in %', v_item.fn;
    END IF;
    EXECUTE replace(
      v_def,
      v_item.anchor,
      v_item.anchor || ' AND NOT public.provider_hidden_from_discovery('
        || CASE WHEN v_item.anchor LIKE '%c.provider_id%' THEN 'c.provider_id' ELSE 'p.id' END
        || ') /* hidden test accounts */'
    );
  END LOOP;
END
$do$;

-- The PO's test tutor account (approved PO decision, 30 Nov 2026). Nothing else
-- about the account changes. No-op where the row does not exist (CI, staging).
UPDATE public.providers
   SET hidden_from_public = true
 WHERE id = 'ab73eb6b-260d-4922-80a3-65d5b26c1721'
   AND NOT hidden_from_public;

-- ===========================================================================
-- #727 «بلغني»: launch leads for at-home services
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.app_launch_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL CHECK (phone ~ '^01[0125][0-9]{8}$'),
  area text NOT NULL CHECK (char_length(area) BETWEEN 1 AND 80),
  door text NOT NULL CHECK (door IN ('babysitting', 'music', 'quran', 'languages', 'tutoring')),
  full_name text CHECK (full_name IS NULL OR char_length(full_name) BETWEEN 1 AND 80),
  locale text NOT NULL DEFAULT 'ar' CHECK (locale IN ('ar', 'en')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  contacted_at timestamptz,
  contacted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT app_launch_leads_phone_door_key UNIQUE (phone, door)
);
CREATE INDEX IF NOT EXISTS app_launch_leads_created_idx ON public.app_launch_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS app_launch_leads_contacted_by_idx ON public.app_launch_leads (contacted_by);

COMMENT ON TABLE public.app_launch_leads IS
  '«بلغني» from the website: people who want an at-home service before the app is on the stores. The phone is used only to tell them.';

ALTER TABLE public.app_launch_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_launch_leads FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS app_launch_leads_admin_select ON public.app_launch_leads;
CREATE POLICY app_launch_leads_admin_select ON public.app_launch_leads
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));
GRANT SELECT ON public.app_launch_leads TO authenticated;

DROP TRIGGER IF EXISTS trg_audit_app_launch_leads ON public.app_launch_leads;
CREATE TRIGGER trg_audit_app_launch_leads
  AFTER UPDATE OR DELETE ON public.app_launch_leads
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_changes();

-- Guests submit through this function only. One row per phone and door: a repeat
-- updates the area and name instead of adding a row, and a flood is refused.
CREATE OR REPLACE FUNCTION public.submit_app_launch_lead(
  p_phone text,
  p_area text,
  p_door text,
  p_name text DEFAULT NULL,
  p_locale text DEFAULT 'ar'
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_phone text;
  v_area text := btrim(COALESCE(p_area, ''));
  v_door text := lower(btrim(COALESCE(p_door, '')));
  v_name text := NULLIF(btrim(COALESCE(p_name, '')), '');
  v_locale text := CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END;
BEGIN
  -- Egyptian mobile: Arabic or Latin digits, with or without +20 / 0020.
  v_phone := translate(COALESCE(p_phone, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789');
  v_phone := regexp_replace(v_phone, '[^0-9]', '', 'g');
  IF v_phone LIKE '0020%' THEN
    v_phone := '0' || substr(v_phone, 5);
  ELSIF v_phone LIKE '20%' AND length(v_phone) = 12 THEN
    v_phone := '0' || substr(v_phone, 3);
  END IF;
  IF v_phone !~ '^01[0125][0-9]{8}$' THEN
    RAISE EXCEPTION 'LEAD_INVALID_PHONE' USING ERRCODE = '22023';
  END IF;

  IF v_door NOT IN ('babysitting', 'music', 'quran', 'languages', 'tutoring') THEN
    RAISE EXCEPTION 'LEAD_INVALID_DOOR' USING ERRCODE = '22023';
  END IF;

  -- An enabled service area from admin settings, or «منطقة تانية».
  IF v_area <> 'other' AND NOT EXISTS (
    SELECT 1
      FROM public.settings s,
           jsonb_array_elements(COALESCE(s.value -> 'areas', '[]'::jsonb)) a
     WHERE s.key = 'service_areas'
       AND COALESCE((a ->> 'enabled')::boolean, false)
       AND a ->> 'name' = v_area
  ) THEN
    RAISE EXCEPTION 'LEAD_INVALID_AREA' USING ERRCODE = '22023';
  END IF;

  IF v_name IS NOT NULL AND char_length(v_name) > 80 THEN
    v_name := left(v_name, 80);
  END IF;

  -- Flood guard: a public form, so cap new rows per hour across everyone.
  IF (SELECT count(*) FROM public.app_launch_leads WHERE created_at > now() - interval '1 hour') >= 300 THEN
    RAISE EXCEPTION 'LEAD_RATE_LIMITED' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.app_launch_leads (phone, area, door, full_name, locale)
  VALUES (v_phone, v_area, v_door, v_name, v_locale)
  ON CONFLICT ON CONSTRAINT app_launch_leads_phone_door_key DO UPDATE
    SET area = EXCLUDED.area,
        full_name = COALESCE(EXCLUDED.full_name, public.app_launch_leads.full_name),
        locale = EXCLUDED.locale,
        updated_at = now()
    -- At most one change per row every 10 minutes.
    WHERE public.app_launch_leads.updated_at < now() - interval '10 minutes';

  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.submit_app_launch_lead(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_app_launch_lead(text, text, text, text, text) TO anon, authenticated;

-- Admin: mark a lead as contacted (or undo it).
CREATE OR REPLACE FUNCTION public.admin_set_app_launch_lead_contacted(p_lead_id uuid, p_contacted boolean)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.app_launch_leads
     SET contacted_at = CASE WHEN p_contacted THEN now() ELSE NULL END,
         contacted_by = CASE WHEN p_contacted THEN auth.uid() ELSE NULL END,
         updated_at = now()
   WHERE id = p_lead_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LEAD_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_app_launch_lead_contacted(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_app_launch_lead_contacted(uuid, boolean) TO authenticated;
