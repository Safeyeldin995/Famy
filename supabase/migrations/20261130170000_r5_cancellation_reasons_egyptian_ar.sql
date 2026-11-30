-- R5 #684: Egyptian Arabic labels for cancellation_reasons (by stable code).

UPDATE public.cancellation_reasons SET name_ar = 'مش هقدر في الميعاد ده' WHERE code = 'provider_unavailable';
UPDATE public.cancellation_reasons SET name_ar = 'ظرف طارئ' WHERE code = 'provider_emergency';
UPDATE public.cancellation_reasons SET name_ar = 'مش عارف أوصل للعميل' WHERE code = 'provider_customer_unreachable';
UPDATE public.cancellation_reasons SET name_ar = 'التفاصيل مختلفة عن الحجز' WHERE code = 'provider_scope_mismatch';
UPDATE public.cancellation_reasons SET name_ar = 'سبب تاني' WHERE code = 'provider_other';

UPDATE public.cancellation_reasons SET name_ar = 'خططي اتغيرت' WHERE code = 'customer_change_of_plans';
UPDATE public.cancellation_reasons SET name_ar = 'لقيت حد تاني' WHERE code = 'customer_found_alternative';
UPDATE public.cancellation_reasons SET name_ar = 'السعر مش مناسب' WHERE code = 'customer_price_concern';
UPDATE public.cancellation_reasons SET name_ar = 'الميعاد مش مناسب' WHERE code = 'customer_scheduling_conflict';
UPDATE public.cancellation_reasons SET name_ar = 'سبب تاني' WHERE code = 'customer_other';

UPDATE public.cancellation_reasons SET name_ar = 'مقدم الخدمة مردش في الوقت' WHERE code = 'provider_no_response';

UPDATE public.cancellation_reasons SET name_ar = 'اتلغى بطلب العميل (الدعم)' WHERE code = 'admin_customer_request';
UPDATE public.cancellation_reasons SET name_ar = 'اتلغى بطلب مقدم الخدمة (الدعم)' WHERE code = 'admin_provider_request';
UPDATE public.cancellation_reasons SET name_ar = 'سبب تاني (الدعم)' WHERE code = 'admin_other';