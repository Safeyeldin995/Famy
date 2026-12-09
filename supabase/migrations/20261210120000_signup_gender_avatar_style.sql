-- Avatar from the gender chosen at sign-up (Product Owner decision, December 2026).
-- The «صورة الحساب» picker is gone: profiles.avatar_style is male or female from
-- «النوع» at registration, and NULL (older accounts) keeps the neutral silhouette.
-- Gender is never guessed from a name.
--
-- How each sign-up path stores it:
--   email sign-up (web, online web, app)  user metadata avatar_style, saved here by
--                                         handle_new_user() when the profile is created
--   phone sign-up (web, app)              the password step sends it; the server saves
--                                         it with the service role
--   Google / Apple / Facebook             the first-time setup screen saves it through
--                                         profiles_self_update (own row)
--   providers                             the onboarding gender (trigger below) fills an
--                                         empty value
--
-- The retired 'initial' value is still allowed by profiles_avatar_style_check (no
-- user data is rewritten here); the apps show it as the neutral silhouette, and the
-- provider onboarding gender may replace it like an empty value.
--
-- Re-runnable: handle_new_user() is patched in place from pg_get_functiondef (so its
-- owner, grants and comment stay) and skipped once it saves avatar_style; each
-- anchor must match exactly once. The trigger is replaced, and the backfill only
-- fills empty values.

-- ---------------------------------------------------------------------------
-- 1. handle_new_user(): save avatar_style from the sign-up metadata
-- ---------------------------------------------------------------------------
-- Latest full definition: 20261208210000_phone_signup_profile_verified.sql.
DO $do$
DECLARE
  v_fn constant regprocedure := 'public.handle_new_user()'::regprocedure;
  v_def text;
  v_new text;
  v_cols_old constant text := E'    avatar_url,\n    phone_verified,\n';
  v_cols_new constant text := E'    avatar_url,\n    avatar_style,\n    phone_verified,\n';
  v_vals_old constant text := E'    v_avatar_url,\n    CASE WHEN v_auth_phone IS NULL THEN true ELSE true END,';
  v_vals_new constant text :=
    E'    v_avatar_url,\n'
    || E'    CASE WHEN NEW.raw_user_meta_data ->> ''avatar_style'' IN (''male'', ''female'')\n'
    || E'      THEN NEW.raw_user_meta_data ->> ''avatar_style'' END,\n'
    || E'    CASE WHEN v_auth_phone IS NULL THEN true ELSE true END,';
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF position('avatar_style' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_cols_old, ''))) / length(v_cols_old) <> 1 THEN
    RAISE EXCEPTION 'signup gender: handle_new_user column anchor not found exactly once';
  END IF;
  IF (length(v_def) - length(replace(v_def, v_vals_old, ''))) / length(v_vals_old) <> 1 THEN
    RAISE EXCEPTION 'signup gender: handle_new_user values anchor not found exactly once';
  END IF;
  v_new := replace(replace(v_def, v_cols_old, v_cols_new), v_vals_old, v_vals_new);
  -- pg_get_functiondef gives CREATE OR REPLACE: same function, owner, grants and comment.
  EXECUTE v_new;
END
$do$;

-- ---------------------------------------------------------------------------
-- 2. Providers: the onboarding gender fills an empty avatar_style
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_provider_gender_avatar_style()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_gender text := lower(NULLIF(btrim(NEW.gender), ''));
BEGIN
  IF v_gender IN ('male', 'female') THEN
    UPDATE public.profiles p
       SET avatar_style = v_gender
      FROM public.providers pv
     WHERE pv.id = NEW.provider_id
       AND p.id = pv.profile_id
       AND (p.avatar_style IS NULL OR p.avatar_style = 'initial');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_provider_gender_avatar_style() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.tg_provider_gender_avatar_style() IS
  'Sets profiles.avatar_style from the provider onboarding gender when the profile has none.';

DROP TRIGGER IF EXISTS trg_provider_gender_avatar_style ON public.provider_onboarding_details;
CREATE TRIGGER trg_provider_gender_avatar_style
  AFTER INSERT OR UPDATE OF gender ON public.provider_onboarding_details
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_gender_avatar_style();

-- Providers who already gave their gender in onboarding (fills empty values only).
UPDATE public.profiles p
   SET avatar_style = lower(btrim(d.gender))
  FROM public.provider_onboarding_details d
  JOIN public.providers pv ON pv.id = d.provider_id
 WHERE p.id = pv.profile_id
   AND (p.avatar_style IS NULL OR p.avatar_style = 'initial')
   AND lower(btrim(d.gender)) IN ('male', 'female');

COMMENT ON COLUMN public.profiles.avatar_style IS
  'Gender chosen at sign-up (male or female), used for the picture shown without a photo. NULL shows a gender-neutral silhouette.';

NOTIFY pgrst, 'reload schema';
