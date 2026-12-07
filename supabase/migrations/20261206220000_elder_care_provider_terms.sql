-- Customer-safe elder-care terms (care type, skills, licensed badge).
-- Direct SELECT on providers is blocked for customers; discovery uses this RPC.

CREATE OR REPLACE FUNCTION public.elder_care_provider_terms(p_provider_ids uuid[])
RETURNS TABLE (
  provider_id uuid,
  care_type public.provider_care_type,
  elder_care_skills text[],
  licensed boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    p.id,
    p.care_type,
    p.elder_care_skills,
    public.provider_elder_care_nurse_verified(p.id)
  FROM public.providers p
  WHERE p.id = ANY (p_provider_ids[1:200])
    AND p.onboarding_status = 'APPROVED';
$function$;

REVOKE ALL ON FUNCTION public.elder_care_provider_terms(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.elder_care_provider_terms(uuid[]) TO anon, authenticated;