-- Legal content: cancellation terms and elder care (PO decisions, 10 Dec 2026).
--
-- A. Terms section 6 (Cancellations and refunds): sections 6.1 to 6.6 are replaced with
--    wording that matches what the app enforces: every service has its own cancellation
--    terms (by type and mode), free until a set time before the start, then a fee; the
--    exact terms are shown before each booking is confirmed; provider cancellations and
--    no-shows refund the full amount to the Famy wallet; a customer cancellation of a
--    prepaid online booking returns the amount minus any fee to the wallet.
--    Sections 6.7 and 6.8 are kept as they are. No numbers are written in the text.
-- B. Elder care: Terms 4.8 and Privacy 3.9 are added to the main documents (the mobile
--    app and the sign-up and footer links only open content_terms and content_privacy,
--    so the main documents are what users see). The separate keys content_terms_elder_care
--    and content_privacy_elder_care are also set, for the admin editor and direct links.
-- "Last updated" in both main documents is set to 10 December 2026.
--
-- A fresh database has no main documents yet, so those two are skipped there (with a NOTICE).
-- Safe to re-run: each replacement is skipped when its new text is already present, and
-- if an old anchor is missing or appears more than once the migration RAISEs and nothing
-- changes. Only settings rows are touched.

DO $$
DECLARE
  v_row     public.settings%ROWTYPE;
  v_ar      text;
  v_en      text;
  v_old     text;
  v_new     text;
  v_marker  text;
BEGIN
  -- Terms
  SELECT * INTO v_row FROM public.settings WHERE key = 'content_terms' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'content_terms does not exist yet (fresh database); main terms left alone.';
  ELSE
  v_ar := v_row.value->>'body_ar';
  v_en := v_row.value->>'body_en';
  IF v_ar IS NULL OR v_en IS NULL THEN
    RAISE EXCEPTION 'content_terms must have body_ar and body_en; nothing was changed.';
  END IF;

  -- terms ar 6.1-6.6
  v_old := $ta1o$6.1 الحجوزات في المنزل: يمكن للعميل إلغاء الحجز من التطبيق. إذا تم الإلغاء خلال الفترة التي تحددها فامي قبل الموعد، أو بعد تحرك مقدم الخدمة، أو لم يحضر العميل، فقد تطبق رسوم إلغاء. يظهر للعميل مقدار الرسوم قبل تأكيد الإلغاء، وتذهب الرسوم لمقدم الخدمة.
6.2 الدروس الأونلاين: الإلغاء مجاني حتى 4 ساعات قبل موعد الحصة. إذا ألغى الطالب خلال آخر 4 ساعات يحتسب عليه 50% من قيمة الحصة.
6.3 إذا ألغى المدرس حصة أونلاين مدفوعة، يضاف المبلغ كاملا إلى محفظة الطالب على فامي فورا.
6.4 المبالغ المستردة من الدروس الأونلاين تضاف إلى رصيد محفظة فامي، ويمكن استخدامها في أي حجز قادم على فامي.
6.5 في الحجوزات في المنزل المدفوعة إلكترونيا والتي ألغاها مقدم الخدمة أو لم يحضر فيها، يسترد العميل المبلغ بنفس طريقة الدفع كلما أمكن ذلك، خلال مدة لا تتجاوز 7 أيام عمل من تأكيد الاسترداد.
6.6 في حالة عدم حضور المدرس لحصة أونلاين، يضاف المبلغ المدفوع كاملا إلى محفظة الطالب على فامي. وفي حالة عدم حضور الطالب، تحتسب عليه رسوم الإلغاء المتأخر المطبقة على الدروس الأونلاين. وإذا لم تتوفر بيانات حضور واضحة، يراجع فريق فامي الحصة ويقرر التسوية المناسبة.$ta1o$;
  v_new := $ta1n$6.1 لكل خدمة شروط إلغاء خاصة بها، بحسب نوع الخدمة ونمطها (أونلاين أو في المنزل).
6.2 الإلغاء مجاني حتى وقت محدد قبل بداية الحجز، وبعد ذلك تطبق رسوم إلغاء. تظهر لك مدة الإلغاء المجاني ومقدار الرسوم قبل تأكيد كل حجز للعلم. وتسري شروط الإلغاء والرسوم الظاهرة لك في التطبيق قبل أن تؤكد الإلغاء، وتذهب الرسوم لمقدم الخدمة.
6.3 إذا ألغيت حجزا أونلاين مدفوعا مسبقا، يضاف إلى محفظة فامي المبلغ المدفوع بعد خصم رسوم الإلغاء إن وجدت. وإذا لم يتم الدفع بعد، يعاد إلى محفظتك ما حجز منها لهذا الحجز.
6.4 إذا ألغى مقدم الخدمة حجزا مدفوعا مسبقا، يضاف المبلغ المدفوع كاملا إلى محفظة فامي فورا، ويمكن استخدامه في أي حجز قادم على فامي.
6.5 إذا لم يحضر مقدم الخدمة في درس أونلاين، يضاف المبلغ المدفوع كاملا إلى محفظة فامي. وفي الحجوزات في المنزل، يبلغ العميل عن ذلك من التطبيق، ويراجع فريق فامي البلاغ ويرد ما يستحقه العميل. ولا تطبق على العميل أي رسوم في الحالتين.
6.6 إذا لم يحضر العميل، تطبق عليه رسوم الإلغاء. وإذا لم تتوفر بيانات حضور واضحة، يراجع فريق فامي الحجز ويقرر التسوية المناسبة.$ta1n$;
  v_marker := $ta1m$6.1 لكل خدمة شروط إلغاء خاصة بها$ta1m$;
  IF position(v_marker IN v_ar) = 0 THEN
    IF (length(v_ar) - length(replace(v_ar, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "terms ar 6.1-6.6" is missing or not unique; nothing was changed.';
    END IF;
    v_ar := replace(v_ar, v_old, v_new);
  END IF;

  -- terms ar 4.8
  v_old := $ta2o$

5. الأسعار والدفع$ta2o$;
  v_new := $ta2n$
4.8 رعاية كبار السن
- فامي منصة وسيطة وليست جهة طبية. تربط فامي العميل بمقدم خدمة مستقل، ولا تقدم رعاية طبية بنفسها.
- تشمل الخدمة زيارات مرافقة وزيارات تمريضية يقدمها مقدمو خدمة تم التحقق منهم.
- لا تقدم فامي خدمات طوارئ. في الحالات الطارئة اتصل بالإسعاف 123.
- يلتزم العميل بتقديم معلومات صحية صحيحة وكاملة عن كبير السن، وتعليمات واضحة بشأن الأدوية، وتحديثها عند تغيرها.
- يمكنك تحديد جنس مقدم الرعاية المفضل عند الحجز (ذكر أو أنثى أو لا يهم).
- يتم الحجز بعلم كبير السن وموافقته، أو بموافقة وليه أو من له الصفة القانونية إذا لم يكن قادرا على الموافقة.
- تعامل فامي البيانات الصحية على أنها بيانات حساسة وفق سياسة الخصوصية.

5. الأسعار والدفع$ta2n$;
  v_marker := $ta2m$4.8 رعاية كبار السن$ta2m$;
  IF position(v_marker IN v_ar) = 0 THEN
    IF (length(v_ar) - length(replace(v_ar, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "terms ar 4.8" is missing or not unique; nothing was changed.';
    END IF;
    v_ar := replace(v_ar, v_old, v_new);
  END IF;

  -- terms ar date
  v_old := $ta3o$آخر تحديث: 29 نوفمبر 2026$ta3o$;
  v_new := $ta3n$آخر تحديث: 10 ديسمبر 2026$ta3n$;
  v_marker := $ta3m$آخر تحديث: 10 ديسمبر 2026$ta3m$;
  IF position(v_marker IN v_ar) = 0 THEN
    IF (length(v_ar) - length(replace(v_ar, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "terms ar date" is missing or not unique; nothing was changed.';
    END IF;
    v_ar := replace(v_ar, v_old, v_new);
  END IF;

  -- terms en 6.1-6.6
  v_old := $te1o$6.1 In-home bookings: the Customer may cancel a booking in the app. If the cancellation happens within the period Famy sets before the booking time, after the Provider has set off, or if the Customer does not show up, a cancellation fee may apply. The Customer sees the fee before confirming the cancellation, and the fee goes to the Provider.
6.2 Online lessons: cancellation is free up to 4 hours before the lesson. If the student cancels within the last 4 hours, 50% of the lesson price is charged.
6.3 If the teacher cancels a paid online lesson, the full amount is added to the student's Famy wallet immediately.
6.4 Refunds for online lessons are added to the Famy wallet balance and can be used for any future booking on Famy.
6.5 For in-home bookings paid online that the Provider cancels or does not show up for, the Customer is refunded by the same payment method where possible, within 7 business days of the refund being confirmed.
6.6 If the teacher does not show up for an online lesson, the full amount paid is added to the student's Famy wallet. If the student does not show up, the late-cancellation fee for online lessons applies. If there is no clear attendance data, the Famy team reviews the lesson and decides the appropriate settlement.$te1o$;
  v_new := $te1n$6.1 Each service has its own cancellation terms, depending on the type of service and its mode (online or at home).
6.2 Cancellation is free up to a set time before the booking starts, and a cancellation fee applies after that. You see the free-cancellation period and the fee amount before you confirm each booking, for your information. The cancellation terms and fee that apply are the ones shown to you in the app before you confirm the cancellation, and the fee goes to the Provider.
6.3 If you cancel an online booking that was paid in advance, the amount paid, minus any cancellation fee, is added to your Famy wallet. If payment has not been made yet, any wallet amount reserved for the booking is returned to your wallet.
6.4 If the Provider cancels a booking that was paid in advance, the full amount paid is added to your Famy wallet immediately and can be used for any future booking on Famy.
6.5 If the Provider does not show up for an online lesson, the full amount paid is added to your Famy wallet. For in-home bookings, the Customer reports it from the app, and the Famy team reviews the report and refunds what is owed to the Customer. No fee applies to the Customer in either case.
6.6 If the Customer does not show up, the cancellation fee applies. If there is no clear attendance data, the Famy team reviews the booking and decides the appropriate settlement.$te1n$;
  v_marker := $te1m$6.1 Each service has its own cancellation terms$te1m$;
  IF position(v_marker IN v_en) = 0 THEN
    IF (length(v_en) - length(replace(v_en, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "terms en 6.1-6.6" is missing or not unique; nothing was changed.';
    END IF;
    v_en := replace(v_en, v_old, v_new);
  END IF;

  -- terms en 4.8
  v_old := $te2o$

5. Prices and payment$te2o$;
  v_new := $te2n$
4.8 Elder care
- Famy is a marketplace, not a medical provider. Famy connects the Customer with an independent Provider and does not provide medical care itself.
- The service includes companionship visits and nursing visits by verified Providers.
- Famy does not provide emergency services. In an emergency call ambulance 123.
- The Customer must give accurate and complete health information about the elderly person, and clear instructions about medication, and keep them up to date.
- You may choose the preferred gender of the caregiver when booking (male, female or no preference).
- The booking is made with the knowledge and consent of the elderly person, or with the consent of their guardian or legal representative if they are unable to consent.
- Famy treats health data as sensitive data, in line with the Privacy Policy.

5. Prices and payment$te2n$;
  v_marker := $te2m$4.8 Elder care$te2m$;
  IF position(v_marker IN v_en) = 0 THEN
    IF (length(v_en) - length(replace(v_en, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "terms en 4.8" is missing or not unique; nothing was changed.';
    END IF;
    v_en := replace(v_en, v_old, v_new);
  END IF;

  -- terms en date
  v_old := $te3o$Last updated: 29 November 2026$te3o$;
  v_new := $te3n$Last updated: 10 December 2026$te3n$;
  v_marker := $te3m$Last updated: 10 December 2026$te3m$;
  IF position(v_marker IN v_en) = 0 THEN
    IF (length(v_en) - length(replace(v_en, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "terms en date" is missing or not unique; nothing was changed.';
    END IF;
    v_en := replace(v_en, v_old, v_new);
  END IF;

  UPDATE public.settings
  SET value = value || jsonb_build_object('body_ar', v_ar, 'body_en', v_en),
      updated_at = now()
  WHERE key = 'content_terms';
  END IF;

  -- Privacy
  SELECT * INTO v_row FROM public.settings WHERE key = 'content_privacy' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'content_privacy does not exist yet (fresh database); main privacy left alone.';
  ELSE
  v_ar := v_row.value->>'body_ar';
  v_en := v_row.value->>'body_en';
  IF v_ar IS NULL OR v_en IS NULL THEN
    RAISE EXCEPTION 'content_privacy must have body_ar and body_en; nothing was changed.';
  END IF;

  -- privacy ar 3.9
  v_old := $pa1o$

4. لماذا نستخدم بياناتك$pa1o$;
  v_new := $pa1n$
3.9 رعاية كبار السن: البيانات الصحية لكبير السن (مثل الأمراض المزمنة والأدوية والحركة واسم الطبيب المعالج وأي ملاحظات صحية) بيانات حساسة.
- لا نجمعها إلا بموافقة كبير السن أو وليه أو من له الصفة القانونية، وفي حدود ما يلزم لتنفيذ الحجز.
- لا يطلع عليها إلا مقدم الخدمة المعين للحجز بعد قبوله، والعدد المحدود من فريق فامي الذين يحتاجون إليها لتشغيل الخدمة أو تقديم الدعم.
- نحتفظ بها للمدة الموضحة في البند 7، ويمكنك طلب حذفها في أي وقت من خلال صفحة المساعدة داخل التطبيق.
- لا نبيعها ولا نستخدمها للإعلانات.

4. لماذا نستخدم بياناتك$pa1n$;
  v_marker := $pa1m$3.9 رعاية كبار السن$pa1m$;
  IF position(v_marker IN v_ar) = 0 THEN
    IF (length(v_ar) - length(replace(v_ar, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "privacy ar 3.9" is missing or not unique; nothing was changed.';
    END IF;
    v_ar := replace(v_ar, v_old, v_new);
  END IF;

  -- privacy ar date
  v_old := $pa2o$آخر تحديث: 29 نوفمبر 2026$pa2o$;
  v_new := $pa2n$آخر تحديث: 10 ديسمبر 2026$pa2n$;
  v_marker := $pa2m$آخر تحديث: 10 ديسمبر 2026$pa2m$;
  IF position(v_marker IN v_ar) = 0 THEN
    IF (length(v_ar) - length(replace(v_ar, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "privacy ar date" is missing or not unique; nothing was changed.';
    END IF;
    v_ar := replace(v_ar, v_old, v_new);
  END IF;

  -- privacy en 3.9
  v_old := $pe1o$

4. Why we use your data$pe1o$;
  v_new := $pe1n$
3.9 Elder care: an elderly person's health data (such as chronic conditions, medication, mobility, the treating doctor's name and any health notes) is sensitive data.
- We collect it only with the consent of the elderly person or their guardian or legal representative, and only as far as needed to carry out the booking.
- It is visible only to the Provider assigned to the booking once the booking is accepted, and to the limited number of Famy staff who need it to run the service or give support.
- We keep it for the period described in section 7, and you can ask us to delete it at any time through the Help page in the app.
- We never sell it or use it for advertising.

4. Why we use your data$pe1n$;
  v_marker := $pe1m$3.9 Elder care$pe1m$;
  IF position(v_marker IN v_en) = 0 THEN
    IF (length(v_en) - length(replace(v_en, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "privacy en 3.9" is missing or not unique; nothing was changed.';
    END IF;
    v_en := replace(v_en, v_old, v_new);
  END IF;

  -- privacy en date
  v_old := $pe2o$Last updated: 29 November 2026$pe2o$;
  v_new := $pe2n$Last updated: 10 December 2026$pe2n$;
  v_marker := $pe2m$Last updated: 10 December 2026$pe2m$;
  IF position(v_marker IN v_en) = 0 THEN
    IF (length(v_en) - length(replace(v_en, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION 'Legal content anchor for "privacy en date" is missing or not unique; nothing was changed.';
    END IF;
    v_en := replace(v_en, v_old, v_new);
  END IF;

  UPDATE public.settings
  SET value = value || jsonb_build_object('body_ar', v_ar, 'body_en', v_en),
      updated_at = now()
  WHERE key = 'content_privacy';
  END IF;
END $$;

-- Separate elder care documents.
INSERT INTO public.settings (key, value)
VALUES (
  'content_terms_elder_care',
  jsonb_build_object('body_ar', $etar$شروط رعاية كبار السن في فامي
آخر تحديث: 10 ديسمبر 2026

1. طبيعة الخدمة
1.1 فامي منصة وسيطة وليست جهة طبية. تربط فامي العميل بمقدم خدمة مستقل، ولا تقدم رعاية طبية بنفسها.
1.2 تشمل الخدمة زيارات مرافقة وزيارات تمريضية يقدمها مقدمو خدمة تم التحقق منهم.

2. الطوارئ
لا تقدم فامي خدمات طوارئ. في الحالات الطارئة اتصل بالإسعاف 123.

3. مسؤولية العميل
3.1 يلتزم العميل بتقديم معلومات صحية صحيحة وكاملة عن كبير السن، وتعليمات واضحة بشأن الأدوية، وتحديثها عند تغيرها.
3.2 يتم الحجز بعلم كبير السن وموافقته، أو بموافقة وليه أو من له الصفة القانونية إذا لم يكن قادرا على الموافقة.
3.3 يلتزم العميل بوجود شخص بالغ مسؤول يمكن التواصل معه أثناء الزيارة، وبتوفير بيئة آمنة لمقدم الخدمة.

4. جنس مقدم الرعاية
يمكنك تحديد جنس مقدم الرعاية المفضل عند الحجز (ذكر أو أنثى أو لا يهم).

5. البيانات الصحية
تعامل فامي البيانات الصحية على أنها بيانات حساسة، وتسري عليها سياسة الخصوصية وسياسة خصوصية رعاية كبار السن.

6. الإلغاء والاسترداد
تسري شروط الإلغاء والاسترداد الواردة في شروط استخدام فامي. تظهر لك شروط الإلغاء الخاصة بالخدمة قبل تأكيد كل حجز.

7. الشروط العامة
تسري شروط استخدام فامي على هذه الخدمة، وعند وجود اختلاف في أمر خاص برعاية كبار السن يعتد بهذه الشروط.$etar$::text, 'body_en', $eten$Famy Elder Care Terms
Last updated: 10 December 2026

1. Nature of the service
1.1 Famy is a marketplace, not a medical provider. Famy connects the Customer with an independent Provider and does not provide medical care itself.
1.2 The service includes companionship visits and nursing visits by verified Providers.

2. Emergencies
Famy does not provide emergency services. In an emergency call ambulance 123.

3. Customer responsibilities
3.1 The Customer must give accurate and complete health information about the elderly person, and clear instructions about medication, and keep them up to date.
3.2 The booking is made with the knowledge and consent of the elderly person, or with the consent of their guardian or legal representative if they are unable to consent.
3.3 The Customer must ensure a responsible adult can be reached during the visit, and must provide a safe environment for the Provider.

4. Caregiver gender
You may choose the preferred gender of the caregiver when booking (male, female or no preference).

5. Health data
Famy treats health data as sensitive data. The Privacy Policy and the Elder Care Privacy Policy apply to it.

6. Cancellations and refunds
The cancellation and refund terms in the Famy Terms of Use apply. You see the cancellation terms for the service before you confirm each booking.

7. General terms
The Famy Terms of Use apply to this service. If there is any difference on a matter specific to elder care, these terms apply.$eten$::text)
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

INSERT INTO public.settings (key, value)
VALUES (
  'content_privacy_elder_care',
  jsonb_build_object('body_ar', $epar$خصوصية رعاية كبار السن في فامي
آخر تحديث: 10 ديسمبر 2026

1. البيانات الصحية بيانات حساسة
البيانات الصحية لكبير السن (مثل الأمراض المزمنة والأدوية والحركة واسم الطبيب المعالج وأي ملاحظات صحية) بيانات حساسة.

2. لماذا نجمعها
لا نجمع هذه البيانات إلا لتنفيذ الحجز وتمكين مقدم الخدمة من أداء الزيارة بأمان، وفي حدود ما يلزم لذلك.

3. الموافقة
لا نجمعها إلا بموافقة كبير السن أو وليه أو من له الصفة القانونية. ويمكن سحب الموافقة في أي وقت، مع العلم أن ذلك قد يمنعنا من تقديم الخدمة.

4. من يطلع عليها
- مقدم الخدمة المعين للحجز بعد قبوله.
- العدد المحدود من فريق فامي الذين يحتاجون إليها لتشغيل الخدمة أو تقديم الدعم.
لا يطلع عليها أي طرف آخر، ولا نبيعها ولا نستخدمها للإعلانات.

5. مدة الاحتفاظ والحذف
نحتفظ بها للمدة الموضحة في سياسة خصوصية فامي، ويمكنك طلب حذفها في أي وقت من خلال صفحة المساعدة داخل التطبيق.

6. سياسة الخصوصية العامة
تسري سياسة خصوصية فامي على هذه البيانات، بما فيها حقوقك في الاطلاع والتصحيح والحذف.$epar$::text, 'body_en', $epen$Famy Elder Care Privacy
Last updated: 10 December 2026

1. Health data is sensitive
An elderly person's health data (such as chronic conditions, medication, mobility, the treating doctor's name and any health notes) is sensitive data.

2. Why we collect it
We collect this data only to carry out the booking and to let the Provider do the visit safely, and only as far as needed for that.

3. Consent
We collect it only with the consent of the elderly person or their guardian or legal representative. Consent can be withdrawn at any time, although this may prevent us from providing the service.

4. Who can see it
- The Provider assigned to the booking, once the booking is accepted.
- The limited number of Famy staff who need it to run the service or give support.
No one else can see it, and we never sell it or use it for advertising.

5. Retention and deletion
We keep it for the period described in the Famy Privacy Policy, and you can ask us to delete it at any time through the Help page in the app.

6. General Privacy Policy
The Famy Privacy Policy applies to this data, including your rights to access, correct and delete it.$epen$::text)
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
