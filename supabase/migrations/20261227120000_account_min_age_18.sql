-- A Famy account is for people aged 18 and over (PO decision, 24 Dec 2026).
-- A parent books for their children, who stay family members (child profiles).
--
-- 1. account_min_age_years(): the one number, mirrored by ACCOUNT_MIN_AGE_YEARS in
--    src/lib/account/accountAge.ts (a test compares them).
-- 2. create_booking: an account holder under 18 can't book an online lesson for
--    themselves (it was 12). A booking for a child profile keeps its rule at every age.
--    The answer uses the code BOOKING_GUARDIAN_CONSENT_REQUIRED because installed app
--    versions translate the code, not this text: they show "a parent's approval is
--    needed", while BOOKING_ONLINE_AGE_MINIMUM would tell a 15 year old "from age 12".
-- 3. A signed-in request can't store a new birth date under 18 on a customer's or a
--    provider's own record.
--
-- Nothing stored changes: no account, birth date or booking is edited, and a birth date
-- under 18 that is already stored stays as it is. Safe to run twice.

CREATE OR REPLACE FUNCTION public.account_min_age_years()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$ SELECT 18 $$;

COMMENT ON FUNCTION public.account_min_age_years() IS
  'Minimum age to hold a Famy account. Mirrors ACCOUNT_MIN_AGE_YEARS in src/lib/account/accountAge.ts.';

REVOKE ALL ON FUNCTION public.account_min_age_years() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.account_min_age_years() TO authenticated, service_role;

-- create_booking is changed in place, so its owner, grants, SECURITY DEFINER and
-- search_path stay as they are.
DO $do$
DECLARE
  v_proc regprocedure := to_regprocedure(
    'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb)'
  );
  v_def text;
  v_old constant text := $old$    ELSIF v_age < 12 THEN
      IF p_family_member_id IS NULL THEN
        -- Students booking for themselves stay 12+.
        RAISE EXCEPTION
          'BOOKING_ONLINE_AGE_MINIMUM: Online lessons are available from age 12.'
          USING ERRCODE = '23514';
      ELSIF v_supervision IS DISTINCT FROM 'parent_online' THEN
$old$;
  v_new constant text := $new$    ELSIF p_family_member_id IS NULL AND v_age < public.account_min_age_years() THEN
      -- An account is for people aged 18 and over; a parent books for a child.
      RAISE EXCEPTION
        'BOOKING_GUARDIAN_CONSENT_REQUIRED: Famy accounts are for people aged 18 and over. Ask a parent to book for you from their own account.'
        USING ERRCODE = '23514';
    ELSIF v_age < 12 THEN
      IF v_supervision IS DISTINCT FROM 'parent_online' THEN
$new$;
BEGIN
  IF v_proc IS NULL THEN
    RAISE EXCEPTION 'account age 18: create_booking signature not found';
  END IF;
  v_def := pg_get_functiondef(v_proc);
  IF position(v_new IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) THEN
    RAISE EXCEPTION 'account age 18: create_booking age rule not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;

-- Signed-in requests only, direct or through an RPC: the service role and migrations
-- have no auth.uid(). The date is Cairo's, like the ages the app shows.
CREATE OR REPLACE FUNCTION public.tg_account_min_age()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.date_of_birth IS NULL OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.date_of_birth IS NOT DISTINCT FROM OLD.date_of_birth THEN
    RETURN NEW;
  END IF;
  IF extract(year FROM age((now() AT TIME ZONE 'Africa/Cairo')::date, NEW.date_of_birth))
     < public.account_min_age_years() THEN
    RAISE EXCEPTION
      'ACCOUNT_AGE_MINIMUM: Famy accounts are for people aged 18 and over. Ask a parent to book for you from their own account.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_account_min_age() FROM PUBLIC, anon, authenticated;

-- Triggers fire in name order: trg_guard_profile_identity_fields answers first, so a
-- date that is already set is still "locked", whatever the new value is.
DROP TRIGGER IF EXISTS trg_min_account_age ON public.profiles;
CREATE TRIGGER trg_min_account_age
  BEFORE INSERT OR UPDATE OF date_of_birth ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_account_min_age();

DROP TRIGGER IF EXISTS trg_min_account_age ON public.provider_onboarding_details;
CREATE TRIGGER trg_min_account_age
  BEFORE INSERT OR UPDATE OF date_of_birth ON public.provider_onboarding_details
  FOR EACH ROW EXECUTE FUNCTION public.tg_account_min_age();

NOTIFY pgrst, 'reload schema';
