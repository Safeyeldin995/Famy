-- Incidents are admin-managed: customers and providers can no longer insert or edit them directly.
DROP POLICY IF EXISTS "users can report incidents" ON public.provider_incidents;
REVOKE INSERT, UPDATE, DELETE ON public.provider_incidents FROM anon, authenticated;
