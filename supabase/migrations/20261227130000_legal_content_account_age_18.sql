-- Legal content: an account is for people aged 18 and over (PO decision, 24 Dec 2026).
--
-- The documents saved in settings (shown at /content/terms and /content/privacy) say the
-- same rule as /terms and /privacy (src/lib/site/legalContent.ts). Replaced, in Arabic and
-- English:
--   Terms 3.1    an account is for 18 and over (it let a student from 12 hold one);
--   Terms 3.2    children do not create accounts, for every service (it left out online
--                lessons);
--   Terms 3.3    the contact details on a child's booking are the parent's (a student under
--                18 used to enter them);
--   Privacy 3.5  an account is for 18 and over (it let a student from 12 register);
--   Privacy 3.6  we do not ask a child for contact details (it described the parent's
--                contact entered by a student under 18);
--   Terms 4.7, Privacy 3.8 (lesson reports) and the Resend line of the privacy text no longer
--   name a parent linked to a student's account; the rest of each line stays;
--   "Last updated" becomes 24 December 2026, only when something in that text changed.
-- The paragraph about students aged 12 to 17 that 20261126200100 could add at the end of the
-- privacy text is removed when it is there word for word. No account is held by a person
-- under 18 (read in Production on 24 Dec 2026), so there is no exception for older accounts.
--
-- Every number stays in use: Terms 3.3 and Privacy 3.6 are replaced, not removed, because
-- other clauses point to numbers (Privacy 3.8 names section 3.1). Terms 3.1.1 and every other
-- line stay as they are.
--
-- Each clause must be one line, followed by the next number, and be about the expected
-- subject, and each phrase about the linked parent must be there once. No other line may name
-- a linked parent, and no parent may be linked to a student account now, because the new
-- lesson report clauses would then be untrue. Otherwise the migration stops and changes
-- nothing. The replaced text stays in the audit log (trg_audit_settings).
--
-- A database without these documents is left alone. Safe to run twice.

DO $$
DECLARE
  v_field record;
  v_edit record;
  v_value jsonb;
  v_text text;
  v_found text[];
  v_paragraph text;
  v_phrase record;
BEGIN
  IF to_regclass('public.student_parent_links') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.student_parent_links WHERE status = 'linked') THEN
      RAISE EXCEPTION 'A parent is linked to a student account; nothing was changed.';
    END IF;
  END IF;

  FOR v_field IN
    SELECT * FROM (VALUES
      ('content_terms', 'body_ar', 'آخر تحديث: [^\r\n]*', 'آخر تحديث: 24 ديسمبر 2026'),
      ('content_terms', 'body_en', 'Last updated: [^\r\n]*', 'Last updated: 24 December 2026'),
      ('content_privacy', 'body_ar', 'آخر تحديث: [^\r\n]*', 'آخر تحديث: 24 ديسمبر 2026'),
      ('content_privacy', 'body_en', 'Last updated: [^\r\n]*', 'Last updated: 24 December 2026')
    ) AS f(key, field, date_line, new_date)
  LOOP
    SELECT value INTO v_value FROM public.settings WHERE key = v_field.key FOR UPDATE;
    IF NOT FOUND THEN
      RAISE NOTICE '% does not exist yet (fresh database); left alone.', v_field.key;
      CONTINUE;
    END IF;
    v_text := v_value->>v_field.field;
    IF v_text IS NULL THEN
      RAISE EXCEPTION '% has no %; nothing was changed.', v_field.key, v_field.field;
    END IF;

    FOR v_edit IN
      -- number: the clause; next: what must follow it; subject: what it must be about today.
      SELECT * FROM (VALUES
        ('content_terms', 'body_ar', '3\.1', '3\.1\.1 ', '(12|18)',
         '3.1 الحساب لمن عمره 18 سنة أو أكثر، على الموقع وفي التطبيق، للعملاء ومقدمي الخدمة. يحجز الآباء والأمهات من حساباتهم لأطفالهم. ومن عمره أقل من 18 سنة يطلب من ولي أمره أن يحجز له'),
        ('content_terms', 'body_ar', '3\.2', '3\.3 ', '^\n3\.2 في غير الدروس الأونلاين',
         '3.2 لا ينشئ الأطفال حسابات في أي خدمة. يضيف ولي الأمر أو الوصي القانوني بيانات الطفل في حسابه، ويكون مسؤولا عنها'),
        ('content_terms', 'body_ar', '3\.3', '(3\.4|4\.) ', 'ولي (الأمر|أمر)',
         '3.3 بيانات التواصل الأساسية في حجز الطفل هي بيانات ولي الأمر أو الوصي القانوني صاحب الحساب، ولا تطلب فامي من الطفل بيانات تواصل'),
        ('content_terms', 'body_en', '3\.1', '3\.1\.1 ', '(12|18)',
         '3.1 An account is for people aged 18 and over, on the website and in the app, for customers and providers. Parents book for their children from their own accounts. A person under 18 asks a parent to book for them.'),
        ('content_terms', 'body_en', '3\.2', '3\.3 ', '^\n3\.2 Outside online lessons',
         '3.2 Children do not create accounts for any service. A parent or legal guardian adds the child''s information to their own account and is responsible for it.'),
        ('content_terms', 'body_en', '3\.3', '(3\.4|4\.) ', '(parent|guardian)',
         '3.3 The main contact details on a child''s booking are those of the parent or legal guardian who holds the account. Famy does not ask the child for contact details.'),
        ('content_privacy', 'body_ar', '3\.5', '3\.6 ', '(12|18)',
         '3.5 الحساب لمن عمره 18 سنة أو أكثر، على الموقع وفي التطبيق. يحجز الآباء والأمهات من حساباتهم لأطفالهم. وإذا حجز صاحب الحساب حصة أونلاين لنفسه، نطلب عمره أو تاريخ ميلاده مرة واحدة للتأكد من ذلك'),
        ('content_privacy', 'body_ar', '3\.6', '3\.7 ', 'ولي (الأمر|أمر)',
         '3.6 لا نطلب من الطفل رقم هاتف أو بريدا إلكترونيا، ونتواصل مع ولي الأمر أو الوصي القانوني ببيانات حسابه'),
        ('content_privacy', 'body_en', '3\.5', '3\.6 ', '(12|18)',
         '3.5 An account is for people aged 18 and over, on the website and in the app. Parents book for their children from their own accounts. If an account holder books an online lesson for themselves, we ask for their age or date of birth once, to confirm this.'),
        ('content_privacy', 'body_en', '3\.6', '3\.7 ', '(parent|guardian)',
         '3.6 We do not ask a child for a phone number or an email. We contact the parent or legal guardian through the details of their own account.')
      ) AS e(key, field, number, next, subject, new_clause)
      WHERE e.key = v_field.key AND e.field = v_field.field
    LOOP
      -- Already done.
      CONTINUE WHEN position(E'\n' || v_edit.new_clause || E'\n' IN v_text) > 0;

      SELECT array_agg(m[1]) INTO v_found
        FROM regexp_matches(
          v_text,
          '(\n' || v_edit.number || ' [^\n]*)(?=[\r\n]+' || v_edit.next || ')', 'g'
        ) AS m;
      IF coalesce(array_length(v_found, 1), 0) <> 1 OR v_found[1] !~ v_edit.subject THEN
        RAISE EXCEPTION '% %: clause % is not the one expected; nothing was changed.',
          v_field.key, v_field.field, replace(v_edit.number, '\', '');
      END IF;
      v_text := replace(v_text, v_found[1], E'\n' || v_edit.new_clause);
    END LOOP;

    FOR v_phrase IN
      SELECT * FROM (VALUES
        ('content_terms', 'body_ar',
         'لا يطلع على التقرير إلا العميل صاحب الحجز وولي الأمر المرتبط بحساب الطالب والمدرس وفريق فامي المصرح له',
         'لا يطلع على التقرير إلا العميل صاحب الحجز والمدرس وفريق فامي المصرح له'),
        ('content_terms', 'body_en',
         'Only the customer who made the booking, the parent linked to the student''s account, the teacher and authorised Famy staff can see the report.',
         'Only the customer who made the booking, the teacher and authorised Famy staff can see the report.'),
        ('content_privacy', 'body_ar',
         'لا يطلع عليها إلا العميل صاحب الحجز وولي الأمر المرتبط بحساب الطالب والمدرس وفريق فامي المصرح له',
         'لا يطلع عليها إلا العميل صاحب الحجز والمدرس وفريق فامي المصرح له'),
        ('content_privacy', 'body_en',
         'Only the customer who made the booking, the parent linked to the student''s account, the teacher and authorised Famy staff can see them.',
         'Only the customer who made the booking, the teacher and authorised Famy staff can see them.'),
        ('content_privacy', 'body_ar',
         'مثل رسائل الحجوزات والمدفوعات وإخطار ولي أمر الطالب.',
         'مثل رسائل الحجوزات والمدفوعات.'),
        ('content_privacy', 'body_en',
         'such as booking and payment emails and notices to a student''s parent.',
         'such as booking and payment emails.')
      ) AS p(key, field, old_phrase, new_phrase)
      WHERE p.key = v_field.key AND p.field = v_field.field
    LOOP
      -- Already done.
      CONTINUE WHEN position(v_phrase.old_phrase IN v_text) = 0
                AND position(v_phrase.new_phrase IN v_text) > 0;
      IF length(v_text) - length(replace(v_text, v_phrase.old_phrase, ''))
         <> length(v_phrase.old_phrase) THEN
        RAISE EXCEPTION '% %: the phrase about the linked parent is not there once (%); nothing was changed.',
          v_field.key, v_field.field, v_phrase.new_phrase;
      END IF;
      v_text := replace(v_text, v_phrase.old_phrase, v_phrase.new_phrase);
    END LOOP;

    IF v_field.key = 'content_privacy' THEN
      FOREACH v_paragraph IN ARRAY ARRAY[
        'للطلاب من 12 إلى 17 سنة: نجمع تاريخ الميلاد للتأكد من الأهلية للحصص الأونلاين. عند الحاجة نجمع هاتف وإيميل ولي الأمر للربط والتواصل بخصوص الحساب والحجوزات.',
        'Students aged 12 to 17: we collect your date of birth to confirm eligibility for online lessons. When required, we also collect a parent or guardian phone number and email to link and contact them about your account and bookings.'
      ] LOOP
        v_text := replace(v_text, E'\n\n' || v_paragraph, '');
      END LOOP;
    END IF;

    IF v_text ~ '(المرتبط بحساب|ولي أمر الطالب|linked to the student|student''s parent)' THEN
      RAISE EXCEPTION '% %: another line still names a linked parent; nothing was changed.',
        v_field.key, v_field.field;
    END IF;

    -- Nothing changed: the date stays too.
    CONTINUE WHEN v_text = v_value->>v_field.field;

    IF (SELECT count(*) FROM regexp_matches(v_text, v_field.date_line, 'g')) <> 1 THEN
      RAISE EXCEPTION '% %: the "last updated" line is not there once; nothing was changed.',
        v_field.key, v_field.field;
    END IF;
    v_text := regexp_replace(v_text, v_field.date_line, v_field.new_date);

    UPDATE public.settings
       SET value = v_value || jsonb_build_object(v_field.field, v_text), updated_at = now()
     WHERE key = v_field.key;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
