-- Remove the «بلغني» app-launch leads feature (#727). PO decision, 1 Dec 2026:
-- the website launches only once the app is in the stores, so collecting
-- "tell me when the app is out" numbers is no longer needed.
--
-- Drops the two RPCs and the table (its audit trigger and policies go with it). The shared
-- tg_audit_changes() function stays. Nothing else referenced these objects.
-- Guard: refuse to drop the table if it holds any rows, so no lead is lost.
-- Re-runnable: every step is IF EXISTS.

DO $guard$
BEGIN
  IF to_regclass('public.app_launch_leads') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.app_launch_leads) THEN
      RAISE EXCEPTION 'APP_LAUNCH_LEADS_NOT_EMPTY: app_launch_leads has rows; export them before dropping';
    END IF;
  END IF;
END
$guard$;

DROP FUNCTION IF EXISTS public.submit_app_launch_lead(text, text, text, text, text);
DROP FUNCTION IF EXISTS public.admin_set_app_launch_lead_contacted(uuid, boolean);

DROP TABLE IF EXISTS public.app_launch_leads;
