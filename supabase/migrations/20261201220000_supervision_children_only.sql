-- Supervision at home is for children only (CTO decision, 1 Dec 2026).
--
-- «مين هيكون موجود مع الطفل؟» was required for every at-home lesson, so an adult
-- booking a Quran, music, language or tutoring lesson for themself had to answer
-- a question about a child. Now, for those lessons, a supervision choice is
-- required only when the booking is for a family member under 18 on the
-- booking date (Cairo calendar). Babysitting always requires it, as before.
-- Online is untouched: the parent confirmation for under-12 lessons and the
-- 12+ rule for students booking for themselves stay exactly as they are.
--
-- A family member with no birth date (the column is NOT NULL today) or one
-- that is not the booker's own counts as a child, so the rule can only relax
-- for an adult, never for a child. The ownership check further down still
-- refuses someone else's family member.
--
-- create_booking is patched in place from its live definition: one anchor,
-- asserted to appear exactly once. No signature change, so grants are kept.

DO $do$
DECLARE
  v_proc regprocedure := 'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb)'::regprocedure;
  v_def text;
  v_marker constant text := 'supervision: children only';
  v_anchor constant text :=
    E'  IF v_mode = \'in_person\' AND v_category_slug IN (\'babysitting\', \'tutoring\', \'quran\', \'music\', \'languages\') THEN\n';
  v_new constant text :=
    E'  -- supervision: children only. Babysitting always; a lesson at home only for a\n'
    || E'  -- family member under 18 on the booking date (Cairo), never an adult booking for themself.\n'
    || E'  IF v_mode = \'in_person\' AND (\n'
    || E'    v_category_slug = \'babysitting\'\n'
    || E'    OR (\n'
    || E'      v_category_slug IN (\'tutoring\', \'quran\', \'music\', \'languages\')\n'
    || E'      AND p_family_member_id IS NOT NULL\n'
    || E'      AND COALESCE((\n'
    || E'        SELECT EXTRACT(year FROM age(\n'
    || E'                 (p_start_at AT TIME ZONE \'Africa/Cairo\')::date,\n'
    || E'                 fm.date_of_birth::date\n'
    || E'               ))::integer < 18\n'
    || E'          FROM public.family_members fm\n'
    || E'         WHERE fm.id = p_family_member_id\n'
    || E'           AND fm.customer_id = v_uid\n'
    || E'           AND fm.date_of_birth IS NOT NULL\n'
    || E'      ), true)\n'
    || E'    )\n'
    || E'  ) THEN\n';
BEGIN
  v_def := pg_get_functiondef(v_proc);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN; -- already applied
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'supervision children only: anchor not found exactly once in create_booking';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_new);
END
$do$;

-- The function was replaced in place (same signature): keep the grants explicit anyway.
REVOKE ALL ON FUNCTION public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb) TO authenticated, service_role;
