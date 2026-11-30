-- Audit round 5 (app) server fixes: #679, #685, #687.
--
-- Functions changed in place (from pg_get_functiondef) assert that each anchor is
-- found exactly once and skip the change when it is already there, so the file
-- can run twice without doubling anything. Their latest definitions on main:
--   tg_validate_booking_transition                20261116120000_cancellation_fee_policy.sql
--   provider_update_teaching_online_session_price (online lessons phase 1, unchanged since)
--   tg_guard_provider_services                    (provider service lifecycle, unchanged since)

-- ===========================================================================
-- #679: online lessons have no travel or arrival steps
-- ===========================================================================
-- The provider home card offered «في الطريق» / «وصلت» for online lessons, and the
-- trigger accepted it. An online lesson in on_the_way is skipped by
-- resolve_online_session_bookings (confirmed/completed only), loses the cancel
-- button, and can draw a customer "provider didn't come" report. Refuse the
-- in-home steps for online bookings, for every signed-in caller (admins included:
-- they settle online lessons through their own tools). System callers
-- (auth.uid() IS NULL) return earlier in the trigger and are unaffected.
DO $do$
DECLARE
  v_fn regprocedure := 'public.tg_validate_booking_transition()'::regprocedure;
  v_def text;
  v_marker constant text := 'BOOKING_ONLINE_NO_TRAVEL_STEPS';
  v_anchor constant text := 'v_is_customer := (OLD.customer_id = v_uid);';
  v_check constant text := 'v_is_customer := (OLD.customer_id = v_uid);'
    || ' IF OLD.service_mode = ''online'' AND NEW.status IN (''on_the_way'', ''arrived'', ''arrival_confirmed'') THEN'
    || ' RAISE EXCEPTION ''BOOKING_ONLINE_NO_TRAVEL_STEPS: Online lessons have no on-the-way or arrival steps.'''
    || ' USING ERRCODE = ''22023''; END IF; /* #679 */';
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'r5 #679: anchor not found exactly once in %', v_fn;
  END IF;
  EXECUTE replace(v_def, v_anchor, v_check);
END
$do$;

-- ===========================================================================
-- #685: online teaching prices only where online lessons are open
-- ===========================================================================
-- Music is at home only and school tutoring is switched off, yet the online
-- settings screen let a teacher save an online price for them. The app now hides
-- them; the RPC refuses them too. Clearing a price (NULL) stays allowed.
DO $do$
DECLARE
  v_fn regprocedure := 'public.provider_update_teaching_online_session_price(uuid,numeric)'::regprocedure;
  v_def text;
  v_marker constant text := 'TEACHING_ONLINE_NOT_ALLOWED';
  v_anchor constant text := 'WHERE s.id = v_cap.service_id;';
  v_check constant text := 'WHERE s.id = v_cap.service_id;'
    || ' IF NOT EXISTS (SELECT 1 FROM public.services s2 JOIN public.categories c2 ON c2.id = s2.category_id'
    || ' WHERE s2.id = v_cap.service_id AND s2.is_active AND s2.online_allowed AND c2.is_active AND c2.online_allowed) THEN'
    || ' RAISE EXCEPTION ''TEACHING_ONLINE_NOT_ALLOWED: Online lessons are not open for this subject.'''
    || ' USING ERRCODE = ''23514''; END IF; /* #685 */';
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'r5 #685: anchor not found exactly once in %', v_fn;
  END IF;
  EXECUTE replace(v_def, v_anchor, v_check);
END
$do$;

-- ===========================================================================
-- #687a: nobody but admin adds or re-opens a service that is switched off
-- ===========================================================================
-- tg_guard_provider_service_insert only stops APPROVED providers (they go through
-- provider_request_service), so a provider still applying could insert a school
-- tutoring row directly. The check covers every signed-in non-admin caller, on
-- insert and when a row moves back to pending/approved. Rows that already exist
-- keep working (price edits, notes), and system callers (auth.uid() IS NULL:
-- service role, cron, migrations) are trusted as before.
DO $do$
DECLARE
  v_fn regprocedure := 'public.tg_guard_provider_services()'::regprocedure;
  v_def text;
  v_marker constant text := 'PROVIDER_SERVICE_INACTIVE';
  v_anchor constant text := 'IF v_becoming_approved AND EXISTS (';
  v_check constant text := 'IF auth.uid() IS NOT NULL AND NOT v_is_admin'
    || ' AND (TG_OP = ''INSERT'' OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN (''pending'', ''approved'')))'
    || ' AND NOT EXISTS (SELECT 1 FROM public.services s JOIN public.categories c ON c.id = s.category_id'
    || ' WHERE s.id = NEW.service_id AND s.is_active AND c.is_active) THEN'
    || ' RAISE EXCEPTION ''PROVIDER_SERVICE_INACTIVE: This service is not open for new providers right now.'''
    || ' USING ERRCODE = ''23514''; END IF; /* #687 */'
    || E'\n\n  IF v_becoming_approved AND EXISTS (';
BEGIN
  v_def := pg_get_functiondef(v_fn);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'r5 #687: anchor not found exactly once in %', v_fn;
  END IF;
  EXECUTE replace(v_def, v_anchor, v_check);
END
$do$;

-- ===========================================================================
-- #687b: public reads see approved offers of approved providers only
-- ===========================================================================
-- ps_public_read was USING (true): anyone, anon included, could list every row,
-- including pending requests, rows of providers still applying, and the price
-- change notes a provider writes to admin. Owners (ps_provider_manage) and admins
-- (ps_admin_all) keep their own policies. Customer reads (preparation notes, the
-- services a provider offers) already ask for approved rows only, and search,
-- matching and guest browsing go through SECURITY DEFINER RPCs.
-- providers has no public read policy, so the approval check needs a definer
-- helper; it only answers whether a provider id is approved.
CREATE OR REPLACE FUNCTION public.is_public_provider(p_provider_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.providers p
    WHERE p.id = p_provider_id AND p.onboarding_status = 'APPROVED'
  );
$$;

REVOKE ALL ON FUNCTION public.is_public_provider(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_public_provider(uuid) TO anon, authenticated;

DROP POLICY IF EXISTS ps_public_read ON public.provider_services;
DROP POLICY IF EXISTS ps_public_read_approved ON public.provider_services;
CREATE POLICY ps_public_read_approved ON public.provider_services
  FOR SELECT TO anon, authenticated
  USING (status = 'approved' AND public.is_public_provider(provider_id));

-- Signed-out visitors also lose the columns that are only for the provider and
-- admin (pending prices, change notes, rejection reasons, review flags).
REVOKE SELECT ON public.provider_services FROM anon;
GRANT SELECT (
  id, provider_id, service_id, status, price_override, online_price_override,
  preparation_notes, created_at
) ON public.provider_services TO anon;
