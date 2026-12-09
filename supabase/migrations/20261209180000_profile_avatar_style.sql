-- Profile avatar style: the illustrated picture shown when a user has no photo.
--   male / female  an illustrated man or woman (woman with shoulder-length hair)
--   initial        the first letter of the name (the old look)
--   NULL           not chosen: a gender-neutral silhouette. Gender is never guessed.
-- A photo always wins over the style.
--
-- Users change their own value through the existing profiles_self_update RLS
-- policy (table-level UPDATE for authenticated, own row only). No new RPC.
--
-- The functions that show someone else's avatar return avatar_style next to
-- avatar_url. They are changed in place from pg_get_functiondef because several
-- were patched in place before (search_marketplace_providers by
-- 20261206130000_elder_care_part_a.sql, guest_search_online_tutors by
-- 20261129170000, the listings by 20261130210000). Latest full definitions:
--   search_marketplace_providers        20261125180000 (+ patches up to 20261206130000)
--   marketplace_provider_details        20261123170000_online_sessions_phase1.sql
--   guest_search_marketplace_providers  20261125180000 (+ 20261130210000)
--   guest_marketplace_provider_details  20261115100000 (SELECT g.* from the guest search)
--   guest_search_online_tutors          20261128130000 (+ 20261129170000, 20261130210000)
--   booking_provider_card               20261126120000_online_web_po_test_fixes.sql
--   booking_party_profiles_with_member_age  20261102141426 (chat, bookings, provider requests)
-- Adding an output column changes the return type, so each function is dropped
-- and created again with the same body, owner grants and comment.
--
-- Re-runnable: the column and constraint are guarded, and a function that
-- already returns avatar_style is skipped. Each anchor must match exactly once.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_style text;

DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_avatar_style_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_avatar_style_check
      CHECK (avatar_style IN ('male', 'female', 'initial'));
  END IF;
END
$do$;

COMMENT ON COLUMN public.profiles.avatar_style IS
  'Picture shown when there is no photo: male, female or initial. NULL shows a gender-neutral silhouette.';

-- ---------------------------------------------------------------------------
-- Return avatar_style next to avatar_url
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_item record;
  v_proc regprocedure;
  v_def text;
  v_new text;
  v_acl aclitem[];
  v_comment text;
  v_grantee oid;
  v_role text;
  v_header constant text := 'avatar_url text,';
  v_header_new constant text := 'avatar_url text, avatar_style text,';
  v_select constant text := 'pr.avatar_url,';
  v_select_new constant text := 'pr.avatar_url, pr.avatar_style,';
BEGIN
  FOR v_item IN
    SELECT * FROM (VALUES
      (1, 'public.search_marketplace_providers(uuid,uuid,text,text)', true),
      (2, 'public.marketplace_provider_details(uuid,uuid,text)', true),
      (3, 'public.guest_search_marketplace_providers(uuid,uuid)', true),
      -- SELECT g.* from the guest search: only its column list changes.
      (4, 'public.guest_marketplace_provider_details(uuid,uuid)', false),
      (5, 'public.guest_search_online_tutors(uuid)', true),
      (6, 'public.booking_provider_card(uuid)', true)
    ) AS t(ord, fn, patch_select)
    ORDER BY ord
  LOOP
    v_proc := to_regprocedure(v_item.fn);
    IF v_proc IS NULL THEN
      RAISE EXCEPTION 'avatar style: % is missing', v_item.fn;
    END IF;
    v_def := pg_get_functiondef(v_proc);
    CONTINUE WHEN position('avatar_style' IN v_def) > 0;

    IF (length(v_def) - length(replace(v_def, v_header, ''))) / length(v_header) <> 1 THEN
      RAISE EXCEPTION 'avatar style: return column anchor not found exactly once in %', v_item.fn;
    END IF;
    v_new := replace(v_def, v_header, v_header_new);

    IF v_item.patch_select THEN
      IF (length(v_new) - length(replace(v_new, v_select, ''))) / length(v_select) <> 1 THEN
        RAISE EXCEPTION 'avatar style: select anchor not found exactly once in %', v_item.fn;
      END IF;
      v_new := replace(v_new, v_select, v_select_new);
    END IF;

    SELECT p.proacl, obj_description(p.oid, 'pg_proc')
      INTO v_acl, v_comment
      FROM pg_proc p
     WHERE p.oid = v_proc;

    EXECUTE 'DROP FUNCTION ' || v_item.fn;
    EXECUTE v_new;

    -- Same EXECUTE grants as before (new functions may get default grants).
    EXECUTE 'REVOKE ALL ON FUNCTION ' || v_item.fn || ' FROM PUBLIC';
    FOR v_role IN
      SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', v_item.fn, v_role);
    END LOOP;
    IF v_acl IS NULL THEN
      EXECUTE 'GRANT EXECUTE ON FUNCTION ' || v_item.fn || ' TO PUBLIC';
    ELSE
      FOR v_grantee IN
        SELECT DISTINCT a.grantee FROM aclexplode(v_acl) a WHERE a.privilege_type = 'EXECUTE'
      LOOP
        IF v_grantee = 0 THEN
          EXECUTE 'GRANT EXECUTE ON FUNCTION ' || v_item.fn || ' TO PUBLIC';
        ELSE
          EXECUTE format(
            'GRANT EXECUTE ON FUNCTION %s TO %I', v_item.fn, pg_get_userbyid(v_grantee)
          );
        END IF;
      END LOOP;
    END IF;
    IF v_comment IS NOT NULL THEN
      EXECUTE format('COMMENT ON FUNCTION %s IS %L', v_item.fn, v_comment);
    END IF;
  END LOOP;
END
$do$;

-- ---------------------------------------------------------------------------
-- Chat and bookings: the other party's avatar style (added as the last column)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.booking_party_profiles_with_member_age(uuid[]);
CREATE FUNCTION public.booking_party_profiles_with_member_age(p_booking_ids uuid[])
RETURNS TABLE (
  booking_id uuid, viewer_role text, other_user_id uuid, other_name text,
  other_avatar_url text, other_phone text, area text, zone_name_en text,
  zone_name_ar text, member_first_name text, member_age_years integer,
  member_age_months integer, other_avatar_style text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.*, CASE WHEN p.member_age_years IS NOT NULL THEN
    (extract(year FROM age((now() AT TIME ZONE 'Africa/Cairo')::date, fm.date_of_birth)) * 12
      + extract(month FROM age((now() AT TIME ZONE 'Africa/Cairo')::date, fm.date_of_birth)))::integer
    END,
    other.avatar_style
  FROM public.booking_party_profiles(p_booking_ids) p
  LEFT JOIN public.booking_family_member_snapshots fm ON fm.booking_id = p.booking_id
  LEFT JOIN public.profiles other ON other.id = p.other_user_id;
$$;
REVOKE ALL ON FUNCTION public.booking_party_profiles_with_member_age(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_party_profiles_with_member_age(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
