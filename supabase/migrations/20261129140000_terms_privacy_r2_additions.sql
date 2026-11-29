-- Terms and Privacy: PO-approved additions (29 Nov 2026), issue #619.
--  Terms 4.7   lesson reports.
--  Terms 6.8   first-lesson guarantee.
--  Terms 7.3   automatic translation.
--  Privacy 3.8 lesson reports as children's data.
--  Privacy 5.2 Anthropic (through Vercel AI Gateway) for translation, Expo for app
--              notifications, and a wider Resend line.
--  Privacy 6   transfers also to the United States.
--  Privacy 10  notification and email controls by type.
--  "Last updated" set to 29 November 2026.
-- Only the content_terms and content_privacy settings rows change. Each pair is applied
-- only when the new text is absent and the old anchor exists, so re-runs do nothing.

DO $$
DECLARE
  v_row  public.settings%ROWTYPE;
  v_text text;
  i int;

  t_ar_old text[] := ARRAY[
    'ويجوز لفامي إيقافها في محافظة معينة.',
    'وقد يؤدي تكرار الإلغاء أو عدم الحضور إلى إيقاف حسابه.',
    'يحق لفامي إخفاء أو حذف أي محتوى يخالف هذه الشروط.',
    'آخر تحديث: 26 نوفمبر 2026'
  ];
  t_ar_new text[] := ARRAY[
    E'ويجوز لفامي إيقافها في محافظة معينة.\n4.7 بعد الحصة قد يكتب المدرس تقريرا قصيرا عنها، وقد يشمل مستوى الطالب وتقدمه في الحفظ في دروس القرآن، ومستواه في الآلة في دروس الموسيقى. لا يطلع على التقرير إلا العميل صاحب الحجز وولي الأمر المرتبط بحساب الطالب والمدرس وفريق فامي المصرح له.',
    E'وقد يؤدي تكرار الإلغاء أو عدم الحضور إلى إيقاف حسابه.\n6.8 ضمان أول حصة: إذا لم تكن أول حصة مع مدرس مناسبة، يمكن للعميل طلب استرداد قيمتها خلال 24 ساعة من انتهائها، ويضاف المبلغ إلى محفظة فامي. يسري الضمان على الحصص المدفوعة مقدما فقط (بالبطاقة أو من المحفظة أو بإنستاباي بعد تأكيد التحويل)، ولا يسري على الحصص المدفوعة نقدا. للضمان حدود لكل عميل ولكل مدرس تظهر في التطبيق، ويجوز لفامي مراجعة الطلب قبل الاسترداد، وإلغاء الضمان وخصم قيمته من المحفظة إذا ردت قيمة الحصة إلى البطاقة لاحقا.',
    E'يحق لفامي إخفاء أو حذف أي محتوى يخالف هذه الشروط.\n7.3 لتسهيل التواصل، تترجم فامي تلقائيا بين العربية والإنجليزية النصوص التي يكتبها المدرسون (النبذة والخبرة والشهادات وتقارير الحصص)، والتقييمات عند طلب ترجمتها، باستخدام خدمة ذكاء اصطناعي. لا تترجم الأسماء وأرقام الهواتف. يظهر النص المترجم مع علامة "مترجم تلقائي"، ويمكن دائما عرض النص الأصلي، وهو النص المعتمد.',
    'آخر تحديث: 29 نوفمبر 2026'
  ];

  t_en_old text[] := ARRAY[
    'and Famy may suspend them in a specific governorate.',
    'Repeated cancellations or no-shows may lead to account suspension.',
    'Famy may hide or remove any content that breaches these terms.',
    'Last updated: 26 November 2026'
  ];
  t_en_new text[] := ARRAY[
    E'and Famy may suspend them in a specific governorate.\n4.7 After a lesson, the teacher may write a short report about it. It may include the student''s level, their memorization progress in Quran lessons, and their level on the instrument in music lessons. Only the customer who made the booking, the parent linked to the student''s account, the teacher and authorised Famy staff can see the report.',
    E'Repeated cancellations or no-shows may lead to account suspension.\n6.8 First-lesson guarantee: if the first lesson with a teacher is not a good fit, the customer can ask for its price back within 24 hours after it ends, and the amount is added to their Famy wallet. The guarantee covers only lessons paid in advance (by card, from the wallet, or by InstaPay once the transfer is confirmed). It does not cover lessons paid in cash. The guarantee has limits per customer and per teacher, shown in the app. Famy may review a claim before refunding it, and may reverse the guarantee and deduct its value from the wallet if the lesson price is later refunded to the card.',
    E'Famy may hide or remove any content that breaches these terms.\n7.3 To make communication easier, Famy automatically translates between Arabic and English the text that teachers write (bio, experience, certificates and lesson reports), and reviews when a translation is requested, using an AI service. Names and phone numbers are not translated. Translated text is marked "Auto-translated", and the original text is always available and is the one that applies.',
    'Last updated: 29 November 2026'
  ];

  p_ar_old text[] := ARRAY[
    'ويمكنك إيقافهما في أي وقت.',
    '- Resend: إرسال الرسائل عبر البريد الإلكتروني، بما فيها إخطار ولي أمر الطالب.',
    '- Google Maps: عرض الخرائط واختيار العنوان.',
    'ومنها دول الاتحاد الأوروبي.',
    '- يمكنك التحكم في إشعارات التطبيق من صفحة إعدادات الإشعارات أو من إعدادات جهازك.',
    'آخر تحديث: 26 نوفمبر 2026'
  ];
  p_ar_new text[] := ARRAY[
    E'ويمكنك إيقافهما في أي وقت.\n3.8 تقارير الحصص: قد يكتب المدرس بعد الحصة تقريرا عن تقدم الطالب، يشمل في دروس القرآن السور والأجزاء التي حفظها أو راجعها، وفي دروس الموسيقى مستواه في الآلة. نعامل هذه التقارير كبيانات أطفال وفقا للبند 3.1، ولا يطلع عليها إلا العميل صاحب الحجز وولي الأمر المرتبط بحساب الطالب والمدرس وفريق فامي المصرح له.',
    '- Resend: إرسال الرسائل عبر البريد الإلكتروني، مثل رسائل الحجوزات والمدفوعات وإخطار ولي أمر الطالب.',
    E'- Google Maps: عرض الخرائط واختيار العنوان.\n- Anthropic (عن طريق Vercel AI Gateway): الترجمة التلقائية للنصوص التي يكتبها المدرسون ولتقارير الحصص، وللتقييمات عند طلب ترجمتها. لا نرسل أرقام الهواتف، ونستخدم مقدمي خدمات يلتزمون بعدم استخدام هذه البيانات في تدريب نماذجهم.\n- Expo: توصيل إشعارات التطبيق إلى جهازك عن طريق خدمات Google وApple.',
    'ومنها دول الاتحاد الأوروبي والولايات المتحدة الأمريكية.',
    '- يمكنك التحكم في إشعارات التطبيق ورسائل البريد الإلكتروني حسب نوعها من صفحة إعدادات الإشعارات، أو إيقاف الإشعارات من إعدادات جهازك.',
    'آخر تحديث: 29 نوفمبر 2026'
  ];

  p_en_old text[] := ARRAY[
    'and you can turn them off at any time.',
    '- Resend: email delivery, including notices to a student''s parent.',
    '- Google Maps: map display and address selection.',
    'including in the European Union.',
    '- You can control app notifications from the notification settings page or from your device settings.',
    'Last updated: 26 November 2026'
  ];
  p_en_new text[] := ARRAY[
    E'and you can turn them off at any time.\n3.8 Lesson reports: after a lesson, the teacher may write a report on the student''s progress. In Quran lessons it covers the surahs and parts memorized or reviewed, and in music lessons the student''s level on the instrument. We treat these reports as children''s data under section 3.1. Only the customer who made the booking, the parent linked to the student''s account, the teacher and authorised Famy staff can see them.',
    '- Resend: email delivery, such as booking and payment emails and notices to a student''s parent.',
    E'- Google Maps: map display and address selection.\n- Anthropic (through Vercel AI Gateway): automatic translation of text written by teachers and of lesson reports, and of reviews when a translation is requested. We do not send phone numbers, and we use providers that commit not to use this data to train their models.\n- Expo: delivering app notifications to your device through Google and Apple services.',
    'including in the European Union and the United States.',
    '- You can control app notifications and emails by type from the notification settings page, or turn off notifications from your device settings.',
    'Last updated: 29 November 2026'
  ];
BEGIN
  -- Terms
  SELECT * INTO v_row FROM public.settings WHERE key = 'content_terms';
  IF FOUND AND jsonb_typeof(v_row.value) = 'object' THEN
    v_text := COALESCE(v_row.value->>'body_ar', '');
    FOR i IN 1 .. array_length(t_ar_old, 1) LOOP
      IF v_text <> '' AND position(t_ar_new[i] in v_text) = 0 AND position(t_ar_old[i] in v_text) > 0 THEN
        v_text := replace(v_text, t_ar_old[i], t_ar_new[i]);
      END IF;
    END LOOP;
    v_row.value := v_row.value || jsonb_build_object('body_ar', v_text);

    v_text := COALESCE(v_row.value->>'body_en', '');
    FOR i IN 1 .. array_length(t_en_old, 1) LOOP
      IF v_text <> '' AND position(t_en_new[i] in v_text) = 0 AND position(t_en_old[i] in v_text) > 0 THEN
        v_text := replace(v_text, t_en_old[i], t_en_new[i]);
      END IF;
    END LOOP;
    v_row.value := v_row.value || jsonb_build_object('body_en', v_text);

    UPDATE public.settings SET value = v_row.value WHERE key = 'content_terms';
  END IF;

  -- Privacy
  SELECT * INTO v_row FROM public.settings WHERE key = 'content_privacy';
  IF FOUND AND jsonb_typeof(v_row.value) = 'object' THEN
    v_text := COALESCE(v_row.value->>'body_ar', '');
    FOR i IN 1 .. array_length(p_ar_old, 1) LOOP
      IF v_text <> '' AND position(p_ar_new[i] in v_text) = 0 AND position(p_ar_old[i] in v_text) > 0 THEN
        v_text := replace(v_text, p_ar_old[i], p_ar_new[i]);
      END IF;
    END LOOP;
    v_row.value := v_row.value || jsonb_build_object('body_ar', v_text);

    v_text := COALESCE(v_row.value->>'body_en', '');
    FOR i IN 1 .. array_length(p_en_old, 1) LOOP
      IF v_text <> '' AND position(p_en_new[i] in v_text) = 0 AND position(p_en_old[i] in v_text) > 0 THEN
        v_text := replace(v_text, p_en_old[i], p_en_new[i]);
      END IF;
    END LOOP;
    v_row.value := v_row.value || jsonb_build_object('body_en', v_text);

    UPDATE public.settings SET value = v_row.value WHERE key = 'content_privacy';
  END IF;
END;
$$;
