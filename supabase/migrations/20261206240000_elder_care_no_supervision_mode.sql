-- Elder care uses home_presence in elder_care_details, not in-person supervision_mode
-- (cameras / adult_present). Revert the create_booking gate added in elder care part A.

DO $$
DECLARE
  v_proc regprocedure;
  v_def text;
  v_anchor text;
  v_new text;
BEGIN
  v_proc :=
    to_regprocedure(
      'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb)'
    );
  IF v_proc IS NULL THEN
    RAISE EXCEPTION 'elder care no supervision: create_booking signature not found';
  END IF;

  SELECT pg_get_functiondef(v_proc) INTO v_def;

  v_anchor :=
    E'  IF v_mode = ''in_person'' AND (\n    v_category_slug IN (''babysitting'', ''elderly-care'')\n    OR (\n      v_category_slug IN (''tutoring'', ''quran'', ''music'', ''languages'')\n';
  v_new :=
    E'  IF v_mode = ''in_person'' AND (\n    v_category_slug = ''babysitting''\n    OR (\n      v_category_slug IN (''tutoring'', ''quran'', ''music'', ''languages'')\n';

  IF position(v_anchor IN v_def) = 0 THEN
  -- Idempotent: already reverted (fresh DBs that never got the elder-care supervision gate).
    IF position(v_new IN v_def) > 0 THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'elder care no supervision: create_booking supervision anchor not found';
  END IF;

  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'elder care no supervision: create_booking supervision anchor not unique';
  END IF;

  v_def := replace(v_def, v_anchor, v_new);
  EXECUTE v_def;
END $$;