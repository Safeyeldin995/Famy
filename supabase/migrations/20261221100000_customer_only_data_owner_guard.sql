-- One account, one role: customer-only data may belong only to a pure customer
-- account (has the customer role, and neither provider nor admin).
--
-- Gap closed here: an admin or provider account could still INSERT rows owned
-- by itself into family_members, addresses, favorites and
-- customer_education_profiles (the owner policies only check owner = auth.uid(),
-- and family_members_admin_all / customer_education_profiles_admin_all let an
-- admin write any row).
--
-- Design: a BEFORE INSERT OR UPDATE OF <owner column> trigger that checks the
-- row's OWNER, not the caller.
--   * Admin support edits keep working: an admin editing a real customer's row
--     passes, because the owner is a pure customer.
--   * An admin (or provider) creating a row owned by itself fails, because the
--     owner is not a pure customer.
--   * Applies to every writer (API, SECURITY DEFINER RPCs such as
--     save_customer_setup, service_role, seeds), so the invariant holds no matter
--     which path writes the row.
--   * UPDATE is checked only when the owner column changes. Existing rows owned
--     by a non-pure-customer (one family_members row in Production) stay
--     readable, and their owner can still delete them. family_members has no
--     DELETE grant: its delete is the soft deactivate (UPDATE is_active = false),
--     so blocking owner-unchanged updates would remove that owner's only delete
--     path. It would also break the yearly grade advance job, which updates
--     every row's education level without a session.
-- Existing policies are unchanged: RLS still decides WHO may write a row; this
-- trigger decides WHOSE row it may be.
-- Error matches search_marketplace_providers / create_booking:
-- 42501 'Customer identity required'.

CREATE OR REPLACE FUNCTION public.is_pure_customer(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p_user_id
        AND ur.role = 'customer'::public.app_role
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p_user_id
        AND ur.role IN ('provider'::public.app_role, 'admin'::public.app_role)
    );
$$;

-- Used only inside SECURITY DEFINER code (the trigger below); not exposed to the API.
REVOKE ALL ON FUNCTION public.is_pure_customer(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_pure_customer(uuid) TO service_role;

-- TG_ARGV[0] is the owner column of the table the trigger is attached to.
CREATE OR REPLACE FUNCTION public.tg_require_customer_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_col text := TG_ARGV[0];
  v_new_owner uuid := (to_jsonb(NEW) ->> v_col)::uuid;
BEGIN
  IF TG_OP = 'UPDATE'
     AND v_new_owner IS NOT DISTINCT FROM (to_jsonb(OLD) ->> v_col)::uuid THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_pure_customer(v_new_owner) THEN
    RAISE EXCEPTION 'Customer identity required' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_require_customer_owner() FROM PUBLIC, anon, authenticated;

-- trg_00_ so it fires before the other BEFORE triggers on these tables
-- (they fire in name order), e.g. trg_addresses_single_default.
DROP TRIGGER IF EXISTS trg_00_require_customer_owner ON public.family_members;
CREATE TRIGGER trg_00_require_customer_owner
  BEFORE INSERT OR UPDATE OF customer_id ON public.family_members
  FOR EACH ROW EXECUTE FUNCTION public.tg_require_customer_owner('customer_id');

DROP TRIGGER IF EXISTS trg_00_require_customer_owner ON public.addresses;
CREATE TRIGGER trg_00_require_customer_owner
  BEFORE INSERT OR UPDATE OF user_id ON public.addresses
  FOR EACH ROW EXECUTE FUNCTION public.tg_require_customer_owner('user_id');

DROP TRIGGER IF EXISTS trg_00_require_customer_owner ON public.favorites;
CREATE TRIGGER trg_00_require_customer_owner
  BEFORE INSERT OR UPDATE OF user_id ON public.favorites
  FOR EACH ROW EXECUTE FUNCTION public.tg_require_customer_owner('user_id');

DROP TRIGGER IF EXISTS trg_00_require_customer_owner ON public.customer_education_profiles;
CREATE TRIGGER trg_00_require_customer_owner
  BEFORE INSERT OR UPDATE OF customer_id ON public.customer_education_profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_require_customer_owner('customer_id');
