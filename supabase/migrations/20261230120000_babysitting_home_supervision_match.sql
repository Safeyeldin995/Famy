-- Babysitting: one question about who is home (#1095).
-- home_presence alone → cameras; family_present → adult_present.
-- Existing rows are unchanged; only new mismatched requests are refused.
--
-- Rollback notes:
--   * Remove the two IF blocks after babysitting_details_normalize in create_booking
--     (search: Babysitting supervision must match who is home).

DO $do$
DECLARE
  v_proc regprocedure := (
    SELECT oid::regprocedure
      FROM pg_proc
     WHERE proname = 'create_booking'
       AND pronamespace = 'public'::regnamespace
     ORDER BY pronargs DESC
     LIMIT 1
  );
  v_def text;
  v_marker constant text := 'Babysitting supervision must match who is home';
  v_anchor constant text := E'    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n';
  v_new constant text :=
    E'    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n'
    || E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''alone''\n'
    || E'       AND p_supervision_mode IS DISTINCT FROM ''cameras'' THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Babysitting supervision must match who is home.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''family_present''\n'
    || E'       AND p_supervision_mode IS DISTINCT FROM ''adult_present'' THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_INVALID_BOOKING_REQUEST: Babysitting supervision must match who is home.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n';
BEGIN
  IF v_proc IS NULL THEN
    RAISE EXCEPTION 'babysitting home supervision: create_booking not found';
  END IF;
  v_def := pg_get_functiondef(v_proc);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting home supervision: anchor not found exactly once in create_booking';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_new);
END
$do$;