-- Clear Modern Standard Arabic names for language subjects and the cash payment method.
UPDATE public.teaching_subjects AS s
SET name_ar = v.name_ar, updated_at = now()
FROM (VALUES
  ('lang_english',       'الإنجليزية'),
  ('lang_arabic_abroad', 'العربية للأطفال خارج مصر'),
  ('lang_french',        'الفرنسية'),
  ('lang_german',        'الألمانية'),
  ('lang_italian',       'الإيطالية'),
  ('lang_spanish',       'الإسبانية'),
  ('lang_chinese',       'الصينية'),
  ('lang_korean',        'الكورية'),
  ('lang_turkish',       'التركية')
) AS v(code, name_ar)
WHERE s.code = v.code;

UPDATE public.payment_methods
SET name_ar = 'الدفع نقدا عند الزيارة',
    instructions_ar = 'ادفع لمقدم الخدمة نقدا مباشرة بعد انتهاء الزيارة',
    updated_at = now()
WHERE code = 'cash_on_delivery';

UPDATE public.payment_methods
SET name_ar = 'الدفع بالبطاقة', updated_at = now()
WHERE code = 'paymob' AND name_ar = 'الدفع بالكارت';
