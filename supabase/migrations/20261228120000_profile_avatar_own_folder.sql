-- profiles.avatar_url: a photo saved through the API is a file in the folder of
-- that profile ("<profile id>/<file>"), or empty. Same rule as certificates
-- (tg_provider_credential_guard) and payment proofs.
--
-- The website and the app only write "<user id>/avatar-….<ext>". The one outside
-- link, a Google or Facebook photo, is written by handle_new_user at sign-up.
--
-- SECURITY INVOKER on purpose, as in tg_guard_profile_identity_fields:
-- current_user is 'authenticated' (or 'anon') only for a direct API write, so
-- the service role, sign-up and account deletion are untouched. A value that is
-- already stored stays until it is changed. No row is changed here.
CREATE OR REPLACE FUNCTION public.tg_guard_profile_avatar_path()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR NEW.avatar_url IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.avatar_url IS NOT DISTINCT FROM OLD.avatar_url THEN
    RETURN NEW;
  END IF;

  IF split_part(NEW.avatar_url, '/', 1) <> NEW.id::text
     OR position('/' IN NEW.avatar_url) = 0
     OR string_to_array(NEW.avatar_url, '/') && ARRAY['', '.', '..'] THEN
    RAISE EXCEPTION 'PROFILE_PHOTO_OUTSIDE_FOLDER: The photo must be in the folder of this profile.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_guard_profile_avatar_path() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_avatar_path ON public.profiles;
CREATE TRIGGER trg_guard_profile_avatar_path
  BEFORE INSERT OR UPDATE OF avatar_url ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_profile_avatar_path();
