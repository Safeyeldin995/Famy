-- Quran wording (PO, 29 Nov): Quran is «تحفيظ», never «دروس».
-- 1. The quran category reads «تحفيظ قرآن» / "Quran memorization".
-- 2. Lesson-report notifications and reminders for Quran say «تقرير الحفظ».
-- submit_lesson_report and process_lesson_report_reminders are re-derived from
-- their latest definitions (20261128190000_lesson_reports.sql); only the copy changes.

UPDATE public.categories
SET name_ar = 'تحفيظ قرآن', name_en = 'Quran memorization', updated_at = now()
WHERE slug = 'quran';

CREATE OR REPLACE FUNCTION public.submit_lesson_report(
  p_booking_id uuid,
  p_covered text,
  p_understanding text,
  p_homework text DEFAULT NULL,
  p_quran jsonb DEFAULT '[]'::jsonb,
  p_music_instrument text DEFAULT NULL,
  p_music_level text DEFAULT NULL,
  p_music_piece text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_b public.bookings%ROWTYPE;
  v_kind text;
  v_existing public.lesson_reports%ROWTYPE;
  v_first boolean;
  v_report_id uuid;
  v_covered text := nullif(btrim(coalesce(p_covered, '')), '');
  v_homework text := nullif(btrim(coalesce(p_homework, '')), '');
  v_instrument text;
  v_level text;
  v_piece text;
  v_entries jsonb := coalesce(p_quran, '[]'::jsonb);
  v_entry jsonb;
  v_pos integer := 0;
  v_kind_entry text;
  v_fs integer;
  v_fa integer;
  v_ts integer;
  v_ta integer;
  v_fs_count integer;
  v_ts_count integer;
  v_learner text;
  v_is_child boolean;
  v_link text;
  v_parent record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'LESSON_REPORT_AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LESSON_REPORT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.providers p WHERE p.id = v_b.provider_id AND p.profile_id = v_uid
  ) THEN
    RAISE EXCEPTION 'LESSON_REPORT_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  -- An online lesson the attendance check found nobody (or one side) attended has no report.
  IF v_b.status::text NOT IN ('completed', 'completion_requested')
     OR coalesce(v_b.online_session_outcome, '') IN ('provider_absent', 'customer_absent', 'both_absent') THEN
    RAISE EXCEPTION 'LESSON_REPORT_NOT_COMPLETED' USING ERRCODE = '22023';
  END IF;

  v_kind := public.lesson_report_kind(v_b.service_id, v_b.teaching_subject_code);
  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'LESSON_REPORT_NOT_TEACHING' USING ERRCODE = '22023';
  END IF;

  IF v_covered IS NULL OR char_length(v_covered) < 2 OR char_length(v_covered) > 600 THEN
    RAISE EXCEPTION 'LESSON_REPORT_COVERED_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_homework IS NOT NULL AND char_length(v_homework) > 600 THEN
    RAISE EXCEPTION 'LESSON_REPORT_HOMEWORK_INVALID' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_understanding, '') NOT IN ('needs_support', 'good', 'excellent') THEN
    RAISE EXCEPTION 'LESSON_REPORT_UNDERSTANDING_INVALID' USING ERRCODE = '22023';
  END IF;

  IF v_kind = 'music' THEN
    v_instrument := coalesce(
      nullif(btrim(coalesce(p_music_instrument, '')), ''),
      CASE WHEN v_b.teaching_subject_code LIKE 'music\_%'
        THEN substr(v_b.teaching_subject_code, 7) END
    );
    v_level := nullif(btrim(coalesce(p_music_level, '')), '');
    v_piece := nullif(btrim(coalesce(p_music_piece, '')), '');
    IF v_instrument IS NULL
       OR v_instrument NOT IN ('guitar', 'oud', 'piano_keyboard', 'violin', 'other') THEN
      RAISE EXCEPTION 'LESSON_REPORT_MUSIC_INSTRUMENT_INVALID' USING ERRCODE = '22023';
    END IF;
    IF v_level IS NULL OR v_level NOT IN ('beginner', 'intermediate', 'advanced') THEN
      RAISE EXCEPTION 'LESSON_REPORT_MUSIC_LEVEL_INVALID' USING ERRCODE = '22023';
    END IF;
    IF v_piece IS NOT NULL AND char_length(v_piece) > 200 THEN
      RAISE EXCEPTION 'LESSON_REPORT_MUSIC_PIECE_INVALID' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF jsonb_typeof(v_entries) <> 'array' THEN
    RAISE EXCEPTION 'LESSON_REPORT_QURAN_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_kind = 'quran' THEN
    IF jsonb_array_length(v_entries) < 1 OR jsonb_array_length(v_entries) > 4 THEN
      RAISE EXCEPTION 'LESSON_REPORT_QURAN_REQUIRED' USING ERRCODE = '22023';
    END IF;
  ELSIF jsonb_array_length(v_entries) > 0 THEN
    RAISE EXCEPTION 'LESSON_REPORT_QURAN_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.lesson_reports WHERE booking_id = v_b.id FOR UPDATE;
  v_first := NOT FOUND;
  IF NOT v_first AND v_existing.created_at < now() - interval '7 days' THEN
    RAISE EXCEPTION 'LESSON_REPORT_EDIT_WINDOW_CLOSED' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.lesson_reports AS r (
    booking_id, report_kind, covered, homework, understanding,
    music_instrument, music_level, music_piece, created_by
  ) VALUES (
    v_b.id, v_kind, v_covered, v_homework, p_understanding,
    v_instrument, v_level, v_piece, v_uid
  )
  ON CONFLICT (booking_id) DO UPDATE SET
    report_kind = EXCLUDED.report_kind,
    covered = EXCLUDED.covered,
    homework = EXCLUDED.homework,
    understanding = EXCLUDED.understanding,
    music_instrument = EXCLUDED.music_instrument,
    music_level = EXCLUDED.music_level,
    music_piece = EXCLUDED.music_piece,
    updated_at = now()
  RETURNING r.id INTO v_report_id;

  DELETE FROM public.lesson_report_quran_entries WHERE report_id = v_report_id;

  IF v_kind = 'quran' THEN
    FOR v_entry IN SELECT value FROM jsonb_array_elements(v_entries)
    LOOP
      v_pos := v_pos + 1;
      IF jsonb_typeof(v_entry) <> 'object' THEN
        RAISE EXCEPTION 'LESSON_REPORT_QURAN_INVALID' USING ERRCODE = '22023';
      END IF;
      v_kind_entry := v_entry ->> 'kind';
      IF coalesce(v_kind_entry, '') NOT IN ('new', 'review', 'tajweed') THEN
        RAISE EXCEPTION 'LESSON_REPORT_QURAN_INVALID' USING ERRCODE = '22023';
      END IF;
      BEGIN
        v_fs := (v_entry ->> 'from_surah')::integer;
        v_fa := (v_entry ->> 'from_ayah')::integer;
        v_ts := (v_entry ->> 'to_surah')::integer;
        v_ta := (v_entry ->> 'to_ayah')::integer;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'LESSON_REPORT_QURAN_INVALID' USING ERRCODE = '22023';
      END;
      SELECT ayah_count INTO v_fs_count FROM public.quran_surahs WHERE number = v_fs;
      SELECT ayah_count INTO v_ts_count FROM public.quran_surahs WHERE number = v_ts;
      IF v_fs_count IS NULL OR v_ts_count IS NULL
         OR v_fa IS NULL OR v_ta IS NULL
         OR v_fa < 1 OR v_fa > v_fs_count
         OR v_ta < 1 OR v_ta > v_ts_count
         OR NOT (v_fs < v_ts OR (v_fs = v_ts AND v_fa <= v_ta)) THEN
        RAISE EXCEPTION 'LESSON_REPORT_QURAN_RANGE_INVALID' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.lesson_report_quran_entries (
        report_id, position, entry_kind, from_surah, from_ayah, to_surah, to_ayah
      ) VALUES (v_report_id, v_pos, v_kind_entry, v_fs, v_fa, v_ts, v_ta);
    END LOOP;
  END IF;

  DELETE FROM public.lesson_report_reminders WHERE booking_id = v_b.id;

  IF v_first THEN
    v_is_child := v_b.family_member_id IS NOT NULL;
    IF v_is_child THEN
      SELECT public.lesson_report_first_name(fm.full_name) INTO v_learner
      FROM public.family_members fm WHERE fm.id = v_b.family_member_id;
    ELSE
      SELECT public.lesson_report_first_name(pr.full_name) INTO v_learner
      FROM public.profiles pr WHERE pr.id = v_b.customer_id;
    END IF;

    v_link := CASE WHEN v_b.service_mode = 'online'
      THEN '/online/lessons/' || v_b.id::text
      ELSE '/booking/' || v_b.id::text END;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_b.customer_id,
      'lesson_report_ready',
      'booking',
      CASE WHEN v_kind = 'quran' THEN
        CASE WHEN v_is_child AND v_learner IS NOT NULL
          THEN v_learner || '''s memorization report is here' ELSE 'Your memorization report is here' END
      ELSE
        CASE WHEN v_is_child AND v_learner IS NOT NULL
          THEN v_learner || '''s lesson report is here' ELSE 'Your lesson report is here' END
      END,
      CASE WHEN v_kind = 'quran'
        THEN 'See what was memorized and reviewed in the session.'
        ELSE 'See what the tutor covered and the homework.' END,
      CASE WHEN v_kind = 'quran' THEN
        CASE WHEN v_is_child AND v_learner IS NOT NULL
          THEN v_learner || '''s memorization report is here' ELSE 'Your memorization report is here' END
      ELSE
        CASE WHEN v_is_child AND v_learner IS NOT NULL
          THEN v_learner || '''s lesson report is here' ELSE 'Your lesson report is here' END
      END,
      CASE WHEN v_kind = 'quran' THEN
        CASE WHEN v_is_child AND v_learner IS NOT NULL
          THEN 'تقرير حفظ ' || v_learner || ' وصل' ELSE 'تقرير الحفظ بتاعك وصل' END
      ELSE
        CASE WHEN v_is_child AND v_learner IS NOT NULL
          THEN 'تقرير حصة ' || v_learner || ' وصل' ELSE 'تقرير حصتك وصل' END
      END,
      CASE WHEN v_kind = 'quran'
        THEN 'See what was memorized and reviewed in the session.'
        ELSE 'See what the tutor covered and the homework.' END,
      CASE WHEN v_kind = 'quran'
        THEN 'شوف المحفظ كتب إيه عن الحفظ والمراجعة'
        ELSE 'شوف المدرس كتب إيه عن الحصة والواجب' END,
      jsonb_build_object('booking_id', v_b.id, 'report_id', v_report_id),
      v_link,
      v_b.id
    );

    -- A self-booking student's linked parent (#419) gets the same news.
    IF NOT v_is_child THEN
      FOR v_parent IN
        SELECT DISTINCT l.parent_id
        FROM public.student_parent_links l
        WHERE l.student_id = v_b.customer_id
          AND l.status = 'linked'
          AND l.decided_at IS NOT NULL
          AND l.parent_id IS NOT NULL
      LOOP
        INSERT INTO public.notifications (
          user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
          payload, deep_link, booking_id
        ) VALUES (
          v_parent.parent_id,
          'lesson_report_ready_parent',
          'booking',
          coalesce(v_learner, 'Your child') || CASE WHEN v_kind = 'quran'
            THEN '''s memorization report is here' ELSE '''s lesson report is here' END,
          CASE WHEN v_kind = 'quran'
            THEN 'See what was memorized and reviewed in the session.'
            ELSE 'See what the tutor covered and the homework.' END,
          coalesce(v_learner, 'Your child') || CASE WHEN v_kind = 'quran'
            THEN '''s memorization report is here' ELSE '''s lesson report is here' END,
          CASE WHEN v_kind = 'quran' THEN 'تقرير حفظ ' ELSE 'تقرير حصة ' END
            || coalesce(v_learner, 'ابنك') || ' وصل',
          CASE WHEN v_kind = 'quran'
            THEN 'See what was memorized and reviewed in the session.'
            ELSE 'See what the tutor covered and the homework.' END,
          CASE WHEN v_kind = 'quran'
            THEN 'شوف المحفظ كتب إيه عن الحفظ والمراجعة'
            ELSE 'شوف المدرس كتب إيه عن الحصة والواجب' END,
          jsonb_build_object('booking_id', v_b.id, 'report_id', v_report_id, 'student_id', v_b.customer_id),
          '/account/students/' || v_b.customer_id::text,
          NULL
        );
      END LOOP;
    END IF;
  END IF;

  RETURN v_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_lesson_report(uuid, text, text, text, jsonb, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_lesson_report(uuid, text, text, text, jsonb, text, text, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.process_lesson_report_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row record;
  v_count integer := 0;
  v_link text;
BEGIN
  FOR v_row IN
    SELECT b.id, b.service_mode, p.profile_id,
      public.lesson_report_kind(b.service_id, b.teaching_subject_code) AS kind,
      CASE WHEN b.family_member_id IS NOT NULL THEN fm.full_name ELSE cp.full_name END AS learner
    FROM public.bookings b
    JOIN public.providers p ON p.id = b.provider_id
    LEFT JOIN public.family_members fm ON fm.id = b.family_member_id
    LEFT JOIN public.profiles cp ON cp.id = b.customer_id
    LEFT JOIN public.lesson_report_reminders rr ON rr.booking_id = b.id
    WHERE b.deleted_at IS NULL
      AND b.status::text IN ('completed', 'completion_requested')
      AND coalesce(b.online_session_outcome, '') NOT IN ('provider_absent', 'customer_absent', 'both_absent')
      AND coalesce(b.session_ended_at, b.completed_at, b.end_at) <= now() - interval '1 hour'
      AND coalesce(b.session_ended_at, b.completed_at, b.end_at) >= now() - interval '7 days'
      AND public.lesson_report_kind(b.service_id, b.teaching_subject_code) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.lesson_reports r WHERE r.booking_id = b.id)
      AND (rr.booking_id IS NULL OR (rr.sent_count < 3 AND rr.last_sent_at <= now() - interval '24 hours'))
    ORDER BY b.end_at
    LIMIT 200
  LOOP
    v_link := CASE WHEN v_row.service_mode = 'online'
      THEN '/online/lessons/' || v_row.id::text
      ELSE '/pro/booking/' || v_row.id::text END;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    ) VALUES (
      v_row.profile_id,
      'lesson_report_reminder',
      'booking',
      CASE WHEN v_row.kind = 'quran' THEN 'Write the memorization report' ELSE 'Write the lesson report' END,
      CASE WHEN v_row.kind = 'quran'
        THEN 'The family is waiting to hear what was memorized and reviewed.'
        ELSE 'The family is waiting for what you covered and the homework.' END,
      CASE WHEN v_row.kind = 'quran' THEN 'Write the memorization report' ELSE 'Write the lesson report' END,
      CASE WHEN v_row.kind = 'quran' THEN 'اكتب تقرير حفظ ' ELSE 'اكتب تقرير حصة ' END
        || coalesce(public.lesson_report_first_name(v_row.learner), 'الطالب'),
      CASE WHEN v_row.kind = 'quran'
        THEN 'The family is waiting to hear what was memorized and reviewed.'
        ELSE 'The family is waiting for what you covered and the homework.' END,
      CASE WHEN v_row.kind = 'quran'
        THEN 'الأهل مستنيين يعرفوا اتحفظ واتراجع إيه'
        ELSE 'الأهل مستنيين تعرفهم اتعلمتوا إيه والواجب' END,
      jsonb_build_object('booking_id', v_row.id),
      v_link,
      v_row.id
    );

    INSERT INTO public.lesson_report_reminders (booking_id, sent_count, last_sent_at)
    VALUES (v_row.id, 1, now())
    ON CONFLICT (booking_id) DO UPDATE SET
      sent_count = public.lesson_report_reminders.sent_count + 1,
      last_sent_at = now();

    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.process_lesson_report_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_lesson_report_reminders() TO service_role;

NOTIFY pgrst, 'reload schema';
