-- Include elder-care terms in provider_onboarding_snapshot (care_type + skills).

DO $do$
DECLARE
  v_def text;
  v_anchor constant text := '''special_needs_experience'', v_provider.special_needs_experience';
BEGIN
  v_def := pg_get_functiondef('public.provider_onboarding_snapshot()'::regprocedure);
  IF position('elder_care_skills' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care: provider_onboarding_snapshot anchor not found exactly once';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    v_anchor
      || ', ''care_type'', v_provider.care_type'
      || ', ''elder_care_skills'', COALESCE(v_provider.elder_care_skills, ''{}''::text[])'
  );
END
$do$;