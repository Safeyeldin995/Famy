-- Babysitting: one question about who is home (#1095).
-- home_presence alone → cameras; family_present → adult_present.
-- Existing rows are unchanged; only new mismatched requests are refused.
--
-- Rollback (run after this migration if needed; restores create_booking before this change):
-- DO $rollback$
-- DECLARE
--   v_proc regprocedure := (
--     SELECT oid::regprocedure FROM pg_proc
--      WHERE proname = 'create_booking' AND pronamespace = 'public'::regnamespace
--      ORDER BY pronargs DESC LIMIT 1
--   );
--   v_def text;
--   v_marker constant text := 'BOOKING_BABYSITTING_SUPERVISION_MISMATCH';
--   v_old_invalid constant text := 'BOOKING_INVALID_BOOKING_REQUEST: Babysitting supervision must match who is home.';
--   v_anchor constant text := E'    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n';
--   v_new constant text :=
--     E'    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n'
--     || E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''alone''\n'
--     || E'       AND p_supervision_mode IS DISTINCT FROM ''cameras'' THEN\n'
--     || E'      RAISE EXCEPTION ''BOOKING_BABYSITTING_SUPERVISION_MISMATCH: Home presence does not match supervision mode.''\n'
--     || E'        USING ERRCODE = ''23514'';\n'
--     || E'    END IF;\n'
--     || E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''family_present''\n'
--     || E'       AND p_supervision_mode IS DISTINCT FROM ''adult_present'' THEN\n'
--     || E'      RAISE EXCEPTION ''BOOKING_BABYSITTING_SUPERVISION_MISMATCH: Home presence does not match supervision mode.''\n'
--     || E'        USING ERRCODE = ''23514'';\n'
--     || E'    END IF;\n';
-- BEGIN
--   IF v_proc IS NULL THEN RAISE EXCEPTION 'rollback: create_booking not found'; END IF;
--   v_def := pg_get_functiondef(v_proc);
--   IF position(v_anchor IN v_def) > 0 AND position(v_marker IN v_def) = 0 AND position(v_old_invalid IN v_def) = 0 THEN
--     RETURN;
--   END IF;
--   IF position(v_new IN v_def) > 0 THEN
--     EXECUTE replace(v_def, v_new, v_anchor);
--     RETURN;
--   END IF;
--   IF position(v_marker IN v_def) > 0 THEN
--     v_def := replace(v_def,
--       E'      RAISE EXCEPTION ''BOOKING_BABYSITTING_SUPERVISION_MISMATCH: Home presence does not match supervision mode.''\n'
--       || E'        USING ERRCODE = ''23514'';\n', '');
--     v_def := replace(v_def,
--       E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''alone''\n'
--       || E'       AND p_supervision_mode IS DISTINCT FROM ''cameras'' THEN\n', '');
--     v_def := replace(v_def,
--       E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''family_present''\n'
--       || E'       AND p_supervision_mode IS DISTINCT FROM ''adult_present'' THEN\n', '');
--     v_def := replace(v_def, E'    END IF;\n', '', 2);
--     EXECUTE v_def;
--   END IF;
-- END
-- $rollback$;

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
  v_marker constant text := 'BOOKING_BABYSITTING_SUPERVISION_MISMATCH';
  v_old_marker constant text := 'BOOKING_INVALID_BOOKING_REQUEST: Babysitting supervision must match who is home.';
  v_anchor constant text := E'    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n';
  v_new constant text :=
    E'    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n'
    || E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''alone''\n'
    || E'       AND p_supervision_mode IS DISTINCT FROM ''cameras'' THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_BABYSITTING_SUPERVISION_MISMATCH: Home presence does not match supervision mode.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n'
    || E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''family_present''\n'
    || E'       AND p_supervision_mode IS DISTINCT FROM ''adult_present'' THEN\n'
    || E'      RAISE EXCEPTION ''BOOKING_BABYSITTING_SUPERVISION_MISMATCH: Home presence does not match supervision mode.''\n'
    || E'        USING ERRCODE = ''23514'';\n'
    || E'    END IF;\n';
  v_old_block constant text :=
    E'    IF v_bs_details IS NOT NULL AND v_bs_details->>''home_presence'' = ''alone''\n'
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
  IF position(v_old_marker IN v_def) > 0 THEN
    IF (length(v_def) - length(replace(v_def, v_old_block, ''))) / length(v_old_block) <> 1 THEN
      RAISE EXCEPTION 'babysitting home supervision: expected prior mismatch block once';
    END IF;
    EXECUTE replace(v_def, v_anchor || v_old_block, v_new);
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting home supervision: anchor not found exactly once in create_booking';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_new);
END
$do$;