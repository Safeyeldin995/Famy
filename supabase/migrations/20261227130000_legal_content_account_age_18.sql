-- Legal content: an account is for people aged 18 and over (PO decision, 24 Dec 2026).
--
-- The documents saved in settings (shown at /content/terms and /content/privacy) say the
-- same rule as /terms and /privacy (src/lib/site/legalContent.ts):
--   Terms 3.1    replaced in Arabic and English (it let a student from 12 hold an account);
--   Privacy 3.5  replaced in Arabic and English;
--   the paragraph about students aged 12 to 17 that 20261126200100 could add at the end of
--   the privacy text is removed when it is there word for word;
--   "Last updated" becomes 24 December 2026.
-- Every other line stays as it is. Terms 3.3 and Privacy 3.6 (the parent's contact) stay,
-- and now apply only to student accounts under 18 that were opened before this update.
--
-- READ BEFORE APPLYING: the wording of 3.1 and 3.5 in Production is not in the repository.
-- Read both clauses, and Terms 3.2, first. Each clause must be one line, followed by the
-- next number, and mention 12 or 18; otherwise the migration stops and changes nothing.
-- The replaced text stays in the audit log (trg_audit_settings).
--
-- A database without these documents is left alone. Safe to run twice.

DO $$
DECLARE
  v_edit record;
  v_key text;
  v_value jsonb;
  v_text text;
  v_found text[];
  v_paragraph text;
BEGIN
  FOREACH v_key IN ARRAY ARRAY['content_terms', 'content_privacy'] LOOP
    SELECT value INTO v_value FROM public.settings WHERE key = v_key FOR UPDATE;
    IF NOT FOUND THEN
      RAISE NOTICE '% does not exist yet (fresh database); left alone.', v_key;
      CONTINUE;
    END IF;

    FOR v_edit IN
      SELECT * FROM (VALUES
        ('content_terms', 'body_ar', '\n3\.1 [^\n]*(?=\n3\.1\.1 )', 'آخر تحديث: [^\n]*',
         'آخر تحديث: 24 ديسمبر 2026',
         '3.1 الحساب لمن عمره 18 سنة أو أكثر، على الموقع وفي التطبيق، للعملاء ومقدمي الخدمة. يحجز الآباء والأمهات لأطفالهم من حساباتهم. ومن عمره أقل من 18 سنة يطلب من ولي أمره أن يحجز له. ويسري البند 3.3 فقط على حسابات الطلاب الأقل من 18 سنة التي فتحت قبل هذا التحديث.'),
        ('content_terms', 'body_en', '\n3\.1 [^\n]*(?=\n3\.1\.1 )', 'Last updated: [^\n]*',
         'Last updated: 24 December 2026',
         '3.1 An account is for people aged 18 and over, on the website and in the app, for customers and providers. Parents book for their children from their own accounts. A person under 18 asks a parent to book for them. Section 3.3 applies only to the accounts of students under 18 that were opened before this update.'),
        ('content_privacy', 'body_ar', '\n3\.5 [^\n]*(?=\n3\.6 )', 'آخر تحديث: [^\n]*',
         'آخر تحديث: 24 ديسمبر 2026',
         '3.5 الحساب لمن عمره 18 سنة أو أكثر، على الموقع وفي التطبيق. يحجز الآباء والأمهات لأطفالهم من حساباتهم. إذا حجز صاحب الحساب حصة أونلاين لنفسه، نطلب تاريخ ميلاده مرة واحدة للتأكد من ذلك. ويسري البند 3.6 فقط على حسابات الطلاب الأقل من 18 سنة التي فتحت قبل هذا التحديث.'),
        ('content_privacy', 'body_en', '\n3\.5 [^\n]*(?=\n3\.6 )', 'Last updated: [^\n]*',
         'Last updated: 24 December 2026',
         '3.5 An account is for people aged 18 and over, on the website and in the app. Parents book for their children from their own accounts. If an account holder books an online lesson for themselves, we ask for their date of birth once, to confirm this. Section 3.6 applies only to the accounts of students under 18 that were opened before this update.')
      ) AS e(key, field, clause, date_line, new_date, new_clause)
      WHERE e.key = v_key
    LOOP
      v_text := v_value->>v_edit.field;
      IF v_text IS NULL THEN
        RAISE EXCEPTION '% has no %; nothing was changed.', v_key, v_edit.field;
      END IF;
      -- Already done.
      CONTINUE WHEN position(E'\n' || v_edit.new_clause || E'\n' IN v_text) > 0;

      SELECT array_agg(m[1]) INTO v_found
        FROM regexp_matches(v_text, '(' || v_edit.clause || ')', 'g') AS m;
      IF coalesce(array_length(v_found, 1), 0) <> 1 OR v_found[1] !~ '(12|18)' THEN
        RAISE EXCEPTION '% %: the age clause is not the one expected; nothing was changed.',
          v_key, v_edit.field;
      END IF;
      v_text := replace(v_text, v_found[1], E'\n' || v_edit.new_clause);

      IF (SELECT count(*) FROM regexp_matches(v_text, v_edit.date_line, 'g')) <> 1 THEN
        RAISE EXCEPTION '% %: the "last updated" line is not there once; nothing was changed.',
          v_key, v_edit.field;
      END IF;
      v_text := regexp_replace(v_text, v_edit.date_line, v_edit.new_date);

      IF v_key = 'content_privacy' THEN
        FOREACH v_paragraph IN ARRAY ARRAY[
          'للطلاب من 12 إلى 17 سنة: نجمع تاريخ الميلاد للتأكد من الأهلية للحصص الأونلاين. عند الحاجة نجمع هاتف وإيميل ولي الأمر للربط والتواصل بخصوص الحساب والحجوزات.',
          'Students aged 12 to 17: we collect your date of birth to confirm eligibility for online lessons. When required, we also collect a parent or guardian phone number and email to link and contact them about your account and bookings.'
        ] LOOP
          v_text := replace(v_text, E'\n\n' || v_paragraph, '');
        END LOOP;
      END IF;

      v_value := v_value || jsonb_build_object(v_edit.field, v_text);
    END LOOP;

    UPDATE public.settings SET value = v_value, updated_at = now()
     WHERE key = v_key AND value IS DISTINCT FROM v_value;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
