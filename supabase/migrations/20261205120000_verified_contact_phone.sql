-- Every account needs a verified Egyptian mobile, whatever the sign-up method.
--
-- Phone sign-ups are verified by their OTP (auth.users.phone). Email, Google and
-- Apple sign-ups add a contact phone through set_my_contact_phone, which stores
-- it unverified (phone_verified = false). This migration adds the server-side
-- step that verifies that phone after an OTP the server itself checked, and
-- makes booking and provider applications wait for it.
--
-- * profiles.phone_verified_at: when the server verified the phone. Only this
--   server path (service role) writes it; clients cannot.
-- * famy_mark_phone_verified(user, phone): service role only. Called by the
--   web/app server after it checked the OTP (Firebase ID token or server OTP).
-- * Bookings made by the customer themself need a verified phone
--   (BOOKING_PHONE_UNVERIFIED). Inserts by admins or the service role keep the
--   existing "has a phone" rule only.
-- * An applicant can only send their provider application (move it to
--   SUBMITTED) with a verified phone (PROVIDER_PHONE_UNVERIFIED).
--
-- No stored data changes. Existing users without a verified phone are asked to
-- verify on their next login or booking.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;

COMMENT ON COLUMN public.profiles.phone_verified_at IS
  'When the server verified this phone by OTP (contact phone verification). Written only by famy_mark_phone_verified.';

-- A verified mobile: a phone is set and it is not an unverified contact phone.
CREATE OR REPLACE FUNCTION public.famy_profile_phone_is_verified(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = p_user_id
       AND p.deleted_at IS NULL
       AND btrim(COALESCE(p.phone, '')) <> ''
       AND p.phone_verified
  );
$function$;

REVOKE ALL ON FUNCTION public.famy_profile_phone_is_verified(uuid) FROM PUBLIC, anon, authenticated;

-- The caller's own phone state, for the app and website.
CREATE OR REPLACE FUNCTION public.my_phone_verification()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_phone text;
  v_verified boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT p.phone, p.phone_verified INTO v_phone, v_verified
    FROM public.profiles p
   WHERE p.id = v_uid;
  RETURN jsonb_build_object(
    'phone', NULLIF(btrim(COALESCE(v_phone, '')), ''),
    'verified', public.famy_profile_phone_is_verified(v_uid)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.my_phone_verification() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_phone_verification() TO authenticated;

-- Phone fields (now including phone_verified_at) change only through the
-- verification paths or by an admin.
CREATE OR REPLACE FUNCTION public.tg_guard_profile_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
     AND auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Suspension status can only be changed by an admin.' USING ERRCODE = '42501';
  END IF;

  IF (NEW.phone IS DISTINCT FROM OLD.phone
      OR NEW.phone_verified IS DISTINCT FROM OLD.phone_verified
      OR NEW.phone_verified_at IS DISTINCT FROM OLD.phone_verified_at)
     AND auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin')
     AND COALESCE(current_setting('famy.allow_phone_write', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Phone can only be changed through verification.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- A signed-in user creating their own profile row (profiles_self_insert) can
-- never start out verified: only handle_new_user (the auth phone) and the server
-- path below mark a phone verified.
CREATE OR REPLACE FUNCTION public.tg_guard_profile_phone_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin')
     AND COALESCE(current_setting('famy.allow_phone_write', true), '') <> 'on' THEN
    NEW.phone_verified_at := NULL;
    IF btrim(COALESCE(NEW.phone, '')) <> '' THEN
      NEW.phone_verified := false;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_guard_profile_phone_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_phone_insert ON public.profiles;
CREATE TRIGGER trg_guard_profile_phone_insert
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_profile_phone_insert();

-- Server-only: mark a phone verified for a user after the server checked an OTP.
CREATE OR REPLACE FUNCTION public.famy_mark_phone_verified(p_user_id uuid, p_phone text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_digits text := public.famy_eg_mobile_digits(p_phone);
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF v_digits IS NULL THEN
    RAISE EXCEPTION 'INVALID_PHONE' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_user_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  -- Phone sign-ups are verified by their own OTP and log in with that phone;
  -- their phone is not changed here.
  IF EXISTS (
    SELECT 1 FROM auth.users u
     WHERE u.id = p_user_id AND NULLIF(u.phone, '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'PHONE_ALREADY_VERIFIED' USING ERRCODE = 'P0001';
  END IF;

  -- The verified owner of a number always wins; another verified account keeps it.
  IF EXISTS (
    SELECT 1 FROM auth.users u
     WHERE u.id <> p_user_id AND u.phone = v_digits
  ) OR EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id <> p_user_id
       AND p.phone = v_digits
       AND p.phone_verified
       AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'PHONE_TAKEN' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('famy.allow_phone_write', 'on', true);

  -- Release the number from accounts that only hold it unverified.
  UPDATE public.profiles
     SET phone = NULL
   WHERE phone = v_digits
     AND phone_verified = false
     AND id <> p_user_id;

  UPDATE public.profiles
     SET phone = v_digits,
         phone_verified = true,
         phone_verified_at = now()
   WHERE id = p_user_id
     AND deleted_at IS NULL;

  RETURN v_digits;
END;
$function$;

REVOKE ALL ON FUNCTION public.famy_mark_phone_verified(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_mark_phone_verified(uuid, text) TO service_role;

-- Bookings: every booking needs a customer phone (unchanged). A booking the
-- customer makes themself also needs that phone verified.
CREATE OR REPLACE FUNCTION public.tg_booking_requires_customer_phone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = NEW.customer_id AND btrim(coalesce(p.phone, '')) <> ''
  ) THEN
    RAISE EXCEPTION 'BOOKING_PHONE_REQUIRED: Add your mobile number before booking.'
      USING ERRCODE = '23514';
  END IF;

  IF auth.uid() IS NOT NULL
     AND auth.uid() = NEW.customer_id
     AND NOT public.famy_profile_phone_is_verified(NEW.customer_id) THEN
    RAISE EXCEPTION 'BOOKING_PHONE_UNVERIFIED: Verify your mobile number before booking.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_booking_requires_customer_phone() FROM PUBLIC, anon, authenticated;

-- Provider applications: submitting needs a verified phone.
CREATE OR REPLACE FUNCTION public.tg_provider_submit_requires_verified_phone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Only the applicant's own submit is held; admin and system transitions are not.
  IF NEW.onboarding_status = 'SUBMITTED'
     AND OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status
     AND OLD.onboarding_status IN ('DRAFT', 'NEEDS_CHANGES')
     AND auth.uid() IS NOT NULL
     AND auth.uid() = NEW.profile_id
     AND NOT public.famy_profile_phone_is_verified(NEW.profile_id) THEN
    RAISE EXCEPTION 'PROVIDER_PHONE_UNVERIFIED: Verify your mobile number before sending your application.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_provider_submit_requires_verified_phone() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_provider_submit_requires_verified_phone ON public.providers;
CREATE TRIGGER trg_provider_submit_requires_verified_phone
  BEFORE UPDATE OF onboarding_status ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_submit_requires_verified_phone();
