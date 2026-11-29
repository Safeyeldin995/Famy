-- The 1 September grade advance (advance_student_grades, cron `0 0 1 9 *`) is a
-- school-tutoring feature. While school tutoring is switched off from admin
-- (categories.slug = 'tutoring' AND NOT is_active, see #585), it must do nothing:
-- no grade changes, no «بقى في X، صح؟» notifications, and last_advanced_year is
-- left untouched so the yearly advance can still run once tutoring is back on.
--
-- Re-derived from 20261126160000_student_learning_profile.sql; the only change
-- is the early return after the advisory lock.

CREATE OR REPLACE FUNCTION public.advance_student_grades()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year int := public.current_school_year();
  v_last int;
  v_members int := 0;
  v_self int := 0;
  r record;
  v_next_code text;
  v_next_id uuid;
  v_label_ar text;
  v_label_en text;
  v_name text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('famy.advance_student_grades'));

  -- School tutoring is switched off: change nothing and notify nobody.
  IF NOT EXISTS (
    SELECT 1 FROM public.categories c WHERE c.slug = 'tutoring' AND c.is_active
  ) THEN
    RETURN jsonb_build_object('status', 'skipped_tutoring_inactive', 'school_year', v_year);
  END IF;

  SELECT NULLIF(value ->> 'last_advanced_year', '')::int INTO v_last
    FROM public.settings WHERE key = 'student_grade_advance';
  IF v_last IS NOT NULL AND v_last >= v_year THEN
    RETURN jsonb_build_object('status', 'already_done', 'school_year', v_year, 'last_advanced_year', v_last);
  END IF;

  PERFORM set_config('app.grade_advance', 'on', true);

  -- Children
  FOR r IN
    SELECT fm.id, fm.customer_id, fm.full_name, l.code AS level_code, c.level_label_style AS style
      FROM public.family_members fm
      JOIN public.teaching_levels l ON l.id = fm.education_level_id
      LEFT JOIN public.teaching_curricula c ON c.id = fm.education_curriculum_id
     WHERE fm.is_active
       AND l.code IN ('kg', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11')
       AND COALESCE(fm.grade_confirmed_for_year, 0) < v_year
     FOR UPDATE OF fm
  LOOP
    v_next_code := CASE r.level_code WHEN 'kg' THEN 'g1' ELSE 'g' || (substr(r.level_code, 2)::int + 1) END;
    SELECT id INTO v_next_id FROM public.teaching_levels WHERE code = v_next_code AND is_active;
    CONTINUE WHEN v_next_id IS NULL;

    UPDATE public.family_members SET education_level_id = v_next_id WHERE id = r.id;

    v_label_ar := public.teaching_level_label(v_next_code, r.style, 'ar');
    v_label_en := public.teaching_level_label(v_next_code, r.style, 'en');
    v_name := COALESCE(NULLIF(btrim(r.full_name), ''), 'ابنك');
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      r.customer_id, 'student_grade_advanced', 'system',
      'New school year',
      COALESCE(NULLIF(btrim(r.full_name), ''), 'Your child') || ' is now in ' || v_label_en || '. Is that right?',
      'New school year', 'سنة دراسية جديدة',
      COALESCE(NULLIF(btrim(r.full_name), ''), 'Your child') || ' is now in ' || v_label_en || '. Is that right?',
      v_name || ' بقى في ' || v_label_ar || '، صح؟',
      jsonb_build_object('family_member_id', r.id, 'level_code', v_next_code, 'school_year', v_year),
      '/account/students?confirm=' || r.id
    );
    v_members := v_members + 1;
  END LOOP;

  -- Students who signed up for themselves
  FOR r IN
    SELECT cep.customer_id, pr.full_name, l.code AS level_code, c.level_label_style AS style
      FROM public.customer_education_profiles cep
      JOIN public.teaching_levels l ON l.id = cep.education_level_id
      LEFT JOIN public.teaching_curricula c ON c.id = cep.education_curriculum_id
      LEFT JOIN public.profiles pr ON pr.id = cep.customer_id
     WHERE l.code IN ('kg', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11')
       AND COALESCE(cep.grade_confirmed_for_year, 0) < v_year
     FOR UPDATE OF cep
  LOOP
    v_next_code := CASE r.level_code WHEN 'kg' THEN 'g1' ELSE 'g' || (substr(r.level_code, 2)::int + 1) END;
    SELECT id INTO v_next_id FROM public.teaching_levels WHERE code = v_next_code AND is_active;
    CONTINUE WHEN v_next_id IS NULL;

    UPDATE public.customer_education_profiles SET education_level_id = v_next_id WHERE customer_id = r.customer_id;

    v_label_ar := public.teaching_level_label(v_next_code, r.style, 'ar');
    v_label_en := public.teaching_level_label(v_next_code, r.style, 'en');
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      r.customer_id, 'student_grade_advanced', 'system',
      'New school year',
      'You are now in ' || v_label_en || '. Is that right?',
      'New school year', 'سنة دراسية جديدة',
      'You are now in ' || v_label_en || '. Is that right?',
      'بقيت في ' || v_label_ar || '، صح؟',
      jsonb_build_object('family_member_id', NULL, 'level_code', v_next_code, 'school_year', v_year),
      '/account/students?confirm=self'
    );
    v_self := v_self + 1;
  END LOOP;

  PERFORM set_config('app.grade_advance', 'off', true);

  INSERT INTO public.settings (key, value, updated_at)
  VALUES (
    'student_grade_advance',
    jsonb_build_object('last_advanced_year', v_year, 'ran_at', now(), 'children', v_members, 'students', v_self),
    now()
  )
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity, diff, reason)
  VALUES (
    auth.uid(), 'system', 'student_grades_advanced', 'settings',
    jsonb_build_object('school_year', v_year, 'children', v_members, 'students', v_self),
    'Yearly school grade advance'
  );

  RETURN jsonb_build_object('status', 'advanced', 'school_year', v_year, 'children', v_members, 'students', v_self);
END;
$$;

REVOKE ALL ON FUNCTION public.advance_student_grades() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advance_student_grades() TO service_role;
