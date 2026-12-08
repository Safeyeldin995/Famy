-- Phone sign-ups: auth.users.phone is already OTP-verified; the profile row must
-- start with phone_verified true (the insert trigger must not clear it).

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_full_name text;
  v_avatar_url text;
  v_auth_phone text := NULLIF(btrim(COALESCE(NEW.phone, '')), '');
BEGIN
  v_role := CASE NEW.raw_user_meta_data ->> 'signup_role'
    WHEN 'provider' THEN 'provider'::public.app_role
    ELSE 'customer'::public.app_role
  END;

  v_full_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    ''
  );
  v_avatar_url := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'avatar_url'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'picture'), '')
  );

  IF v_auth_phone IS NOT NULL THEN
    PERFORM set_config('famy.allow_phone_write', 'on', true);
    UPDATE public.profiles
       SET phone = NULL
     WHERE phone = v_auth_phone
       AND phone_verified = false
       AND id <> NEW.id;
  END IF;

  PERFORM set_config('famy.allow_phone_write', 'on', true);

  INSERT INTO public.profiles (
    id,
    phone,
    email,
    full_name,
    avatar_url,
    phone_verified,
    phone_verified_at
  )
  VALUES (
    NEW.id,
    v_auth_phone,
    NEW.email,
    v_full_name,
    v_avatar_url,
    CASE WHEN v_auth_phone IS NULL THEN true ELSE true END,
    CASE WHEN v_auth_phone IS NULL THEN NULL ELSE now() END
  );
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role);
  RETURN NEW;
END;
$$;