-- Review fixes for #1073: bookability matches guest search, visibility reasons, grants, teaching_required.
--
-- Rollback (reverse order):
--   1. Restore admin_providers_list, provider_onboarding_requirements, admin_provider_onboarding_action
--      from 20261231140000_teaching_required_honest_approval.sql definitions (or prior migration chain).
--   2. DROP FUNCTION public.provider_customer_visibility_reason_ar(uuid);
--   3. DROP FUNCTION public.provider_customer_visibility_notice(uuid, boolean);
--   4. DROP FUNCTION public.provider_has_customer_bookable_service(uuid);
--   5. Re-apply prior teaching_required cap.status predicate if needed.

-- ---------------------------------------------------------------------------
-- 1. Bookable = appears in the same guest searches customers use
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provider_has_customer_bookable_service(p_provider_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_provider public.providers;
BEGIN
  SELECT * INTO v_provider FROM public.providers WHERE id = p_provider_id;
  IF NOT FOUND
     OR v_provider.onboarding_status <> 'APPROVED'::public.provider_onboarding_status
     OR v_provider.is_active IS NOT TRUE
     OR v_provider.deleted_at IS NOT NULL THEN
    RETURN false;
  END IF;
  IF v_provider.hidden_from_public IS TRUE
     OR public.provider_hidden_from_discovery(p_provider_id)
     OR public.provider_cash_debt_blocked_core(p_provider_id) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.guest_search_online_tutors(NULL) g WHERE g.id = p_provider_id) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.zone_providers zp
    JOIN public.guest_search_marketplace_providers(zp.zone_id, NULL) g ON g.id = p_provider_id
    WHERE zp.provider_id = p_provider_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_has_customer_bookable_service(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.provider_customer_visibility_reason_ar(p_provider_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_provider public.providers;
  v_parts text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO v_provider FROM public.providers WHERE id = p_provider_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF public.provider_has_customer_bookable_service(p_provider_id) THEN RETURN NULL; END IF;
  IF v_provider.hidden_from_public IS TRUE OR public.provider_hidden_from_discovery(p_provider_id) THEN
    v_parts := array_append(v_parts, 'الحساب غير ظاهر في البحث');
  END IF;
  IF public.provider_cash_debt_blocked_core(p_provider_id) THEN
    v_parts := array_append(v_parts, 'يوجد مديونية تمنع الظهور');
  END IF;
  IF v_provider.vacation_mode IS TRUE THEN
    v_parts := array_append(v_parts, 'أوقفت استقبال الطلبات');
  END IF;
  IF v_provider.offering_mode::text = 'online' AND NOT EXISTS (
    SELECT 1 FROM public.provider_services ps
    JOIN public.services s ON s.id = ps.service_id
    WHERE ps.provider_id = p_provider_id AND ps.status = 'approved' AND s.online_allowed IS TRUE
  ) THEN
    v_parts := array_append(v_parts, 'لا توجد خدمة أونلاين معتمدة');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.provider_services ps
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    WHERE ps.provider_id = p_provider_id AND ps.status = 'approved'
      AND c.slug IN ('tutoring', 'quran', 'music', 'languages')
      AND NOT EXISTS (
        SELECT 1 FROM public.provider_teaching_capabilities cap
        WHERE cap.provider_id = p_provider_id AND cap.service_id = ps.service_id
          AND cap.status IN ('pending', 'approved')
      )
  ) THEN
    v_parts := array_append(v_parts, 'أضف المواد والأسعار');
  ELSIF EXISTS (
    SELECT 1
    FROM public.provider_services ps
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories c ON c.id = s.category_id
    WHERE ps.provider_id = p_provider_id AND ps.status = 'approved'
      AND c.slug IN ('tutoring', 'quran', 'music', 'languages')
      AND NOT EXISTS (
        SELECT 1 FROM public.provider_teaching_capabilities cap
        WHERE cap.provider_id = p_provider_id AND cap.service_id = ps.service_id
          AND cap.status = 'approved'
      )
      AND EXISTS (
        SELECT 1 FROM public.provider_teaching_capabilities cap
        WHERE cap.provider_id = p_provider_id AND cap.service_id = ps.service_id
          AND cap.status = 'pending'
      )
  ) THEN
    v_parts := array_append(v_parts, 'المواد قيد المراجعة');
  END IF;
  IF v_provider.offering_mode::text <> 'online'
     AND NOT EXISTS (
       SELECT 1 FROM public.zone_providers zp
       JOIN public.zones z ON z.id = zp.zone_id
       WHERE zp.provider_id = p_provider_id AND z.is_active
     ) THEN
    v_parts := array_append(v_parts, 'اختر منطقة الخدمة');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.availability_rules ar WHERE ar.provider_id = p_provider_id) THEN
    v_parts := array_append(v_parts, 'حدد مواعيد العمل');
  END IF;
  RETURN NULLIF(array_to_string(v_parts, '، '), '');
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_customer_visibility_reason_ar(uuid) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.provider_customer_visibility_notice(uuid);

CREATE OR REPLACE FUNCTION public.provider_customer_visibility_notice(p_provider_id uuid, p_after_unsuspend boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_reason_ar text;
  v_body_ar text;
  v_body_en text;
  v_link text := '/pro';
BEGIN
  IF public.provider_has_customer_bookable_service(p_provider_id) THEN
    RETURN jsonb_build_object(
      'visible', true,
      'title_ar', CASE WHEN p_after_unsuspend
        THEN 'أعدنا تفعيل حسابك، وأصبحت ظاهرا للعملاء مرة أخرى'
        ELSE 'تمت الموافقة على طلبك، وأصبحت ظاهرا للعملاء' END,
      'title_en', CASE WHEN p_after_unsuspend THEN 'Account active again — visible to customers' ELSE 'Application approved' END,
      'body_ar', 'يمكن للعملاء حجزك الآن',
      'body_en', 'Customers can book you now',
      'deep_link', '/pro'
    );
  END IF;
  v_reason_ar := public.provider_customer_visibility_reason_ar(p_provider_id);
  v_body_ar := CASE WHEN p_after_unsuspend THEN 'أعدنا تفعيل حسابك' ELSE 'تمت الموافقة على طلبك' END;
  v_body_en := CASE WHEN p_after_unsuspend THEN 'Your account is active again.' ELSE 'Your application is approved.' END;
  IF v_reason_ar IS NOT NULL AND btrim(v_reason_ar) <> '' THEN
    v_body_ar := v_body_ar || '، و' || v_reason_ar;
    v_body_en := v_body_en || ' ' || v_reason_ar;
  ELSE
    v_body_ar := v_body_ar || '، وأكمل الخطوات المتبقية ليستطيع العملاء حجزك';
    v_body_en := v_body_en || ' Finish the remaining steps so customers can book you.';
  END IF;
  IF position('منطقة' IN COALESCE(v_reason_ar, '')) > 0 THEN
    v_link := '/pro/profile';
  ELSIF position('مواعيد' IN COALESCE(v_reason_ar, '')) > 0 THEN
    v_link := '/pro/setup/hours';
  ELSIF position('المواد' IN COALESCE(v_reason_ar, '')) > 0 THEN
    v_link := '/pro/setup/subjects';
  END IF;
  RETURN jsonb_build_object(
    'visible', false,
    'title_ar', CASE WHEN p_after_unsuspend THEN 'أعدنا تفعيل حسابك' ELSE 'تمت الموافقة على طلبك' END,
    'title_en', CASE WHEN p_after_unsuspend THEN 'Account active again' ELSE 'Application approved' END,
    'body_ar', v_body_ar,
    'body_en', v_body_en,
    'deep_link', v_link
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_customer_visibility_notice(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- teaching_required: suspended rows do not satisfy the rule (single-line anchor patch).
DO $do$
DECLARE
  v_fn constant regprocedure := 'public.provider_onboarding_requirements(uuid)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_old constant text := 'AND cap.status <> ''rejected''';
  v_new constant text := 'AND cap.status IN (''pending'', ''approved'')';
BEGIN
  IF position(v_new IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'teaching_required: cap.status anchor not found exactly once in provider_onboarding_requirements';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;

-- Admin list: reason when not customer-bookable
DO $do$
DECLARE
  v_fn constant regprocedure := 'public.admin_providers_list(text,text,text,integer,integer)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_anchor constant text := '''customer_bookable'', CASE';
  v_insert constant text :=
    '''customer_bookable'', CASE';
BEGIN
  IF position('customer_visibility_reason_ar' IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'admin_providers_list: customer_bookable anchor not found exactly once';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    '''customer_visibility_reason_ar'', public.provider_customer_visibility_reason_ar(pg.id), ''customer_bookable'', CASE'
  );
END
$do$;
