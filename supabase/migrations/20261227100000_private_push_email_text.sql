-- The visit report, lesson report and school year notifications: no health detail and no
-- student name in the texts listed here.
--
-- A push shows on a locked phone and an email leaves Famy, and both read the same
-- notifications row as the in-app list. So the text is made private where it is written,
-- and the detail stays on the screen the notification opens, after sign-in (the visit
-- report card is on the booking page of the app and of the website):
--   1. submit_elder_visit_report: a report marked needs_doctor said that the older person
--      needs a doctor. It now asks for the report to be read now. The type
--      (elder_visit_report_urgent), the high priority in the payload and the link are the
--      same. A report that is not urgent keeps its text.
--   2. submit_lesson_report: the child's first name leaves the title, for the parent who
--      booked and for a linked parent. A student's own report keeps its text.
--   3. process_lesson_report_reminders: the learner's first name leaves the tutor's Arabic
--      title. The English title never had it.
--   4. advance_student_grades: the child's full name leaves the yearly grade question.
--
-- Not changed here, and still carrying a name: the guardian link notifications (the
-- student's name) and the booking request (the customer's name).
--
-- Copy only: no change to who is notified, types, links, checks, money, RLS or grants
-- (CREATE OR REPLACE keeps the owner and the grants), and past notifications are not
-- touched. Each live function is patched in place, the migration stops and changes nothing
-- if one is not the expected version, and a re-run does nothing.

DO $do$
DECLARE
  v_elder constant text :=
    'public.submit_elder_visit_report(uuid,smallint,smallint,numeric,numeric,smallint,jsonb,text,text,text)';
  v_lesson constant text := 'public.submit_lesson_report(uuid,text,text,text,jsonb,text,text,text)';
  v_reminder constant text := 'public.process_lesson_report_reminders()';
  v_grade constant text := 'public.advance_student_grades()';
  -- Function, old text, new text, and how many times the old text is there: twice for
  -- English, which is written to title and title_en, or to body and body_en.
  v_patches constant text[] := ARRAY[
    ARRAY[v_elder,
      $q$THEN 'Elder visit report: needs a doctor' ELSE$q$,
      $q$THEN 'Important visit report: read it now' ELSE$q$,
      '2'],
    ARRAY[v_elder,
      $q$THEN 'تقرير الزيارة: يحتاج طبيبا' ELSE$q$,
      $q$THEN 'تقرير زيارة مهم، اقرأه الآن' ELSE$q$,
      '1'],
    ARRAY[v_elder,
      $q$
      'See what the nurse recorded during the visit.',$q$,
      $q$
      CASE WHEN p_general_condition = 'needs_doctor'
        THEN 'Open the report and act as soon as possible.'
        ELSE 'See what the nurse recorded during the visit.' END,$q$,
      '2'],
    ARRAY[v_elder,
      $q$THEN 'الحالة تحتاج طبيبا — راجع تقرير الزيارة'$q$,
      $q$THEN 'افتح التقرير وتصرف في أقرب وقت'$q$,
      '1'],

    -- The parent who booked the lesson
    ARRAY[v_lesson,
      $q$THEN v_learner || '''s memorization report is here' ELSE 'Your memorization report is here'$q$,
      $q$THEN 'The memorization report is ready' ELSE 'Your memorization report is here'$q$,
      '2'],
    ARRAY[v_lesson,
      $q$THEN v_learner || '''s lesson report is here' ELSE 'Your lesson report is here'$q$,
      $q$THEN 'The lesson report is ready' ELSE 'Your lesson report is here'$q$,
      '2'],
    ARRAY[v_lesson,
      $q$THEN 'تقرير حفظ ' || v_learner || ' جاهز' ELSE 'تقرير حفظك جاهز'$q$,
      $q$THEN 'تقرير الحفظ جاهز' ELSE 'تقرير حفظك جاهز'$q$,
      '1'],
    ARRAY[v_lesson,
      $q$THEN 'تقرير حصة ' || v_learner || ' جاهز' ELSE 'تقرير حصتك جاهز'$q$,
      $q$THEN 'تقرير الحصة جاهز' ELSE 'تقرير حصتك جاهز'$q$,
      '1'],
    -- The linked parent of a student who booked alone
    ARRAY[v_lesson,
      $q$coalesce(v_learner, 'Your child') || CASE WHEN v_kind = 'quran'
            THEN '''s memorization report is here' ELSE '''s lesson report is here' END$q$,
      $q$CASE WHEN v_kind = 'quran'
            THEN 'The memorization report is ready' ELSE 'The lesson report is ready' END$q$,
      '2'],
    ARRAY[v_lesson,
      $q$CASE WHEN v_kind = 'quran' THEN 'تقرير حفظ ' ELSE 'تقرير حصة ' END
            || coalesce(v_learner, 'ابنك') || ' جاهز'$q$,
      $q$CASE WHEN v_kind = 'quran' THEN 'تقرير الحفظ جاهز' ELSE 'تقرير الحصة جاهز' END$q$,
      '1'],

    ARRAY[v_reminder,
      $q$CASE WHEN v_row.kind = 'quran' THEN 'اكتب تقرير حفظ ' ELSE 'اكتب تقرير حصة ' END
        || coalesce(public.lesson_report_first_name(v_row.learner), 'الطالب')$q$,
      $q$CASE WHEN v_row.kind = 'quran' THEN 'اكتب تقرير الحفظ' ELSE 'اكتب تقرير الحصة' END$q$,
      '1'],

    ARRAY[v_grade,
      $q$COALESCE(NULLIF(btrim(r.full_name), ''), 'Your child') || ' is now in '$q$,
      $q$'Your child is now in '$q$,
      '2'],
    ARRAY[v_grade,
      $q$v_name || ' أصبح في ' || v_label_ar$q$,
      $q$'هل أصبح طفلك في ' || v_label_ar$q$,
      '1']
  ];
  v_patch text[];
  v_def text;
  v_times integer;
BEGIN
  FOREACH v_patch SLICE 1 IN ARRAY v_patches LOOP
    v_def := pg_get_functiondef(v_patch[1]::regprocedure);
    v_times := v_patch[4]::integer;
    -- Already applied: skipped, so a second run does not stop on the missing old text.
    CONTINUE WHEN
      (length(v_def) - length(replace(v_def, v_patch[3], ''))) / length(v_patch[3]) = v_times;
    IF (length(v_def) - length(replace(v_def, v_patch[2], ''))) / length(v_patch[2]) <> v_times THEN
      RAISE EXCEPTION 'private push and email text: expected text not found % time(s) in %: %',
        v_times, v_patch[1], v_patch[2];
    END IF;
    EXECUTE replace(v_def, v_patch[2], v_patch[3]);
  END LOOP;
END
$do$;
