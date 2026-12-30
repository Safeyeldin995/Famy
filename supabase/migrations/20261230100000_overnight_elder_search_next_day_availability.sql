-- Issue #1056: overnight elder search must require the morning availability rule on the
-- weekday after the evening rule, matching check_booking_slot (not any morning rule).

DO $do$
DECLARE
  v_fn constant regprocedure :=
    'public.marketplace_eligibility_internal(uuid,uuid,uuid,text)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_marker constant text := 'ar_m.weekday = ((ar.weekday + 1) % 7)';
  v_old text :=
    E'                WHERE ar_m.provider_id = c.id\n'
    || E'                  AND ar_m.end_time > ar_m.start_time\n';
  v_new text :=
    E'                WHERE ar_m.provider_id = c.id\n'
    || E'                  AND ar_m.weekday = ((ar.weekday + 1) % 7)::smallint\n'
    || E'                  AND ar_m.end_time > ar_m.start_time\n';
BEGIN
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position('elderly-overnight-assistance' IN v_def) = 0 THEN
    RAISE EXCEPTION 'overnight elder search: elderly-overnight-assistance branch missing';
  END IF;

  IF position(v_old IN v_def) = 0 AND position(replace(v_old, E'\n', E'\r\n') IN v_def) > 0 THEN
    v_old := replace(v_old, E'\n', E'\r\n');
    v_new := replace(v_new, E'\n', E'\r\n');
  END IF;

  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'overnight elder search: morning-rule anchor not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;