-- Final audit round 1 fixes: UI, admin, provider and customer (#602, #606, #588, #589, #590).
--
--  * #602: teaching capabilities of a switched-off category (or inactive service) are not
--    public. The public read policy on provider_teaching_capabilities now requires the
--    service and its category to be live, so every customer surface (web and app, cards,
--    profiles, booking forms) stops showing school subjects, prices and durations while
--    school tutoring is off. Owners and admins still see everything.
--  * #606: payment method instructions in plain Egyptian Arabic, no diacritics, «فامي».
--  * #588: new admin work queue «pending_certificates» (certificates waiting for review).
--  * #589: campaign segments for tutors and babysitters reach only approved, active
--    providers with an approved, live service.
--  * #590: «مدرسين بيانات ناقصة» ignores switched-off categories.
--
-- Functions re-derived from their latest definitions on main:
--  * admin_tutors_missing_teaching_data_ids, admin_work_queue_provider_ids:
--    20261126160000_student_learning_profile.sql
--  * admin_work_queue_counts: 20261126220000_admin_work_queue_batch_c.sql
--  * famy_campaign_audience: 20261128161700_push_email_honest_delivery.sql
-- Signatures and grants are unchanged.

-- ---------------------------------------------------------------------------
-- 1. #602: live-service helper + public capability policy
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.teaching_service_is_live(p_service_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.services s
      JOIN public.categories c ON c.id = s.category_id
     WHERE s.id = p_service_id
       AND s.is_active
       AND c.is_active
  );
$$;
REVOKE ALL ON FUNCTION public.teaching_service_is_live(uuid) FROM PUBLIC;
-- Used inside the public RLS policy below, so callers need EXECUTE. It only reveals
-- whether a service is publicly offered, which the catalog already shows.
GRANT EXECUTE ON FUNCTION public.teaching_service_is_live(uuid) TO anon, authenticated;

DROP POLICY IF EXISTS teaching_cap_public_approved ON public.provider_teaching_capabilities;
CREATE POLICY teaching_cap_public_approved
  ON public.provider_teaching_capabilities
  FOR SELECT
  TO anon, authenticated
  USING (status = 'approved' AND public.teaching_service_is_live(service_id));

-- ---------------------------------------------------------------------------
-- 2. #606: payment method instructions
-- ---------------------------------------------------------------------------
UPDATE public.payment_methods
   SET instructions_ar = 'ادفع كاش لمقدم الخدمة بعد ما الخدمة تخلص',
       instructions_en = 'Pay your provider in cash when the service is done'
 WHERE code = 'cash_on_delivery';

UPDATE public.payment_methods
   SET instructions_ar = 'حول المبلغ على إنستاباي وارفع صورة الإيصال، وفريق فامي هيراجعه',
       instructions_en = 'Transfer the amount by InstaPay and upload a photo of the receipt. The Famy team will review it'
 WHERE code = 'instapay';

-- ---------------------------------------------------------------------------
-- 3. #590: tutors missing teaching data, live categories only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_tutors_missing_teaching_data_ids()
RETURNS TABLE (provider_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT p.id
    FROM public.providers p
    JOIN public.provider_services ps ON ps.provider_id = p.id AND ps.status = 'approved'
   WHERE p.onboarding_status = 'APPROVED'
     AND public.teaching_service_is_live(ps.service_id)
     AND EXISTS (
       SELECT 1 FROM public.teaching_subject_services tss WHERE tss.service_id = ps.service_id
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.provider_teaching_capabilities c
        WHERE c.provider_id = p.id AND c.service_id = ps.service_id AND c.status = 'approved'
     )
     AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
$$;
REVOKE ALL ON FUNCTION public.admin_tutors_missing_teaching_data_ids() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. #588: pending certificates in «مطلوب منك» and the providers badge
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_work_queue_counts()
RETURNS TABLE(queue text, item_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_cutoff timestamptz;
  v_sla_hours integer;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  SELECT s.completion_auto_from INTO v_cutoff
  FROM public.booking_expiry_settings() s;
  v_sla_hours := public.provider_review_sla_hours();

  RETURN QUERY
  SELECT 'new_applications'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.resubmitted_at IS NULL
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'resubmitted_applications'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.resubmitted_at IS NOT NULL
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'applications_over_sla'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW')
      AND COALESCE(p.resubmitted_at, p.submitted_at, p.created_at) < now() - (v_sla_hours || ' hours')::interval
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'new_service_requests'::text, count(*) FROM public.provider_services ps
    JOIN public.providers p ON p.id = ps.provider_id
    WHERE ps.status = 'pending' AND p.onboarding_status = 'APPROVED'
      AND ps.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'price_change_requests'::text, count(*) FROM public.provider_services ps
    WHERE ps.status = 'approved'
      AND (
        ps.pending_price_override IS NOT NULL
        OR ps.pending_online_price_override IS NOT NULL
      )
      AND ps.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'pending_services'::text, count(*) FROM public.provider_services ps
    WHERE ps.status = 'pending'
      AND ps.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'pending_teaching_groups'::text, count(*) FROM (
    SELECT 1 FROM public.provider_teaching_capabilities c WHERE c.status = 'pending'
      AND c.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
    GROUP BY c.provider_id, c.service_id, c.subject_id, c.curriculum_id,
      c.session_duration_min, c.session_price
  ) groups_pending
  UNION ALL
  SELECT 'pending_documents'::text, count(*) FROM public.provider_documents d
    WHERE d.status = 'pending'
      AND d.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'pending_certificates'::text, count(DISTINCT pc.provider_id) FROM public.provider_certificates pc
    WHERE pc.status = 'pending'
      AND pc.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'documents_expiring_soon'::text, count(*) FROM public.provider_documents d
    WHERE d.status = 'approved'
      AND d.expires_at IS NOT NULL
      AND d.expires_at <= now() + interval '30 days'
      AND d.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'open_cases'::text,
    (SELECT count(*) FROM public.disputes d WHERE d.status IN ('open', 'info_requested'))
    + (SELECT count(*) FROM public.support_tickets s WHERE s.status IN ('open', 'pending'))
    + (SELECT count(*) FROM public.no_show_reports r WHERE r.status IN ('open', 'info_requested'))
  UNION ALL
  SELECT 'bookings_needing_action'::text,
    (SELECT count(*) FROM public.bookings b WHERE b.status IN ('disputed', 'no_show'))
  UNION ALL
  SELECT 'online_session_reviews'::text,
    (SELECT count(*) FROM public.online_session_admin_reviews rc WHERE rc.status = 'open')
  UNION ALL
  SELECT 'online_lesson_issue_reports'::text,
    (SELECT count(*) FROM public.online_lesson_issue_reports r WHERE r.status = 'open')
  UNION ALL
  SELECT 'ugc_reports'::text,
    (SELECT count(*) FROM public.ugc_reports u WHERE u.status = 'open')
  UNION ALL
  SELECT 'payments_pending_review'::text, count(*) FROM public.payments pay
    WHERE pay.status = 'pending_review'
  UNION ALL
  SELECT 'bookings_lifecycle_attention'::text, count(*) FROM public.bookings b
    WHERE
      (b.status = 'confirmed' AND b.end_at < now())
      OR (b.status = 'arrived' AND b.status_changed_at < now() - interval '30 minutes')
      OR (b.status = 'completion_requested'
          AND b.completion_requested_at IS NOT NULL
          AND b.completion_requested_at < v_cutoff
          AND b.completion_requested_at < now() - interval '12 hours')
      OR (b.status = 'in_progress' AND now() > b.start_at + (b.end_at - b.start_at) + interval '2 hours')
  UNION ALL
  SELECT 'pending_settlements'::text,
    (SELECT count(*) FROM public.provider_settlements s WHERE s.status = 'pending')
  UNION ALL
  SELECT 'providers_at_cash_limit'::text,
    (
      SELECT count(*)
      FROM public.providers p
      WHERE p.onboarding_status = 'APPROVED'
        AND public.provider_cash_debt_blocked(p.id)
        AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
    )
  UNION ALL
  SELECT 'tutors_missing_teaching_data'::text,
    (SELECT count(*) FROM public.admin_tutors_missing_teaching_data_ids());
END;
$$;
REVOKE ALL ON FUNCTION public.admin_work_queue_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_work_queue_counts() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_work_queue_provider_ids(p_queue text)
RETURNS TABLE(provider_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_queue = 'new_applications' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.resubmitted_at IS NULL
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'resubmitted_applications' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.resubmitted_at IS NOT NULL
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'applications_over_sla' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW')
        AND COALESCE(p.resubmitted_at, p.submitted_at, p.created_at)
          < now() - (public.provider_review_sla_hours() || ' hours')::interval
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'new_service_requests' THEN
    RETURN QUERY SELECT DISTINCT ps.provider_id FROM public.provider_services ps
      JOIN public.providers p ON p.id = ps.provider_id
      WHERE ps.status = 'pending' AND p.onboarding_status = 'APPROVED'
        AND ps.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'price_change_requests' THEN
    RETURN QUERY SELECT DISTINCT ps.provider_id FROM public.provider_services ps
      WHERE ps.status = 'approved'
        AND (ps.pending_price_override IS NOT NULL OR ps.pending_online_price_override IS NOT NULL)
        AND ps.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_services' THEN
    RETURN QUERY SELECT DISTINCT ps.provider_id FROM public.provider_services ps
      WHERE ps.status = 'pending'
        AND ps.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_teaching_groups' THEN
    RETURN QUERY SELECT DISTINCT c.provider_id FROM public.provider_teaching_capabilities c
      WHERE c.status = 'pending'
        AND c.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_documents' THEN
    RETURN QUERY SELECT DISTINCT d.provider_id FROM public.provider_documents d
      WHERE d.status = 'pending'
        AND d.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_certificates' THEN
    RETURN QUERY SELECT DISTINCT pc.provider_id FROM public.provider_certificates pc
      WHERE pc.status = 'pending'
        AND pc.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'documents_expiring_soon' THEN
    RETURN QUERY SELECT DISTINCT d.provider_id FROM public.provider_documents d
      WHERE d.status = 'approved'
        AND d.expires_at IS NOT NULL
        AND d.expires_at <= now() + interval '30 days'
        AND d.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'tutors_missing_teaching_data' THEN
    RETURN QUERY SELECT m.provider_id FROM public.admin_tutors_missing_teaching_data_ids() m;
  ELSE
    RAISE EXCEPTION 'Unknown provider work queue.' USING ERRCODE = '23514';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_work_queue_provider_ids(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_work_queue_provider_ids(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. #589: campaign segments reach only live providers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.famy_campaign_audience(p_target text)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT a.user_id
  FROM (
    SELECT ur.user_id
    FROM public.user_roles ur
    WHERE p_target IN ('customers', 'all') AND ur.role = 'customer'
    UNION
    SELECT ur.user_id
    FROM public.user_roles ur
    WHERE p_target IN ('providers', 'all') AND ur.role = 'provider'
    UNION
    SELECT b.customer_id
    FROM public.bookings b
    WHERE p_target = 'customers_online' AND b.service_mode = 'online'
    UNION
    SELECT b.customer_id
    FROM public.bookings b
    WHERE p_target = 'customers_in_person' AND b.service_mode IS DISTINCT FROM 'online'
    UNION
    SELECT p.profile_id
    FROM public.providers p
    JOIN public.provider_services ps ON ps.provider_id = p.id AND ps.status = 'approved'
    JOIN public.services s ON s.id = ps.service_id AND s.is_active
    JOIN public.categories c ON c.id = s.category_id AND c.is_active
    WHERE p_target = 'providers_tutoring' AND c.slug IN ('tutoring', 'quran', 'music')
      AND p.onboarding_status = 'APPROVED' AND p.is_active AND p.deleted_at IS NULL
    UNION
    SELECT p.profile_id
    FROM public.providers p
    JOIN public.provider_services ps ON ps.provider_id = p.id AND ps.status = 'approved'
    JOIN public.services s ON s.id = ps.service_id AND s.is_active
    JOIN public.categories c ON c.id = s.category_id AND c.is_active
    WHERE p_target = 'providers_babysitting' AND c.slug = 'babysitting'
      AND p.onboarding_status = 'APPROVED' AND p.is_active AND p.deleted_at IS NULL
  ) a
  WHERE a.user_id IS NOT NULL
    AND NOT public.has_role(a.user_id, 'admin');
$$;
REVOKE ALL ON FUNCTION public.famy_campaign_audience(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_campaign_audience(text) TO service_role;

NOTIFY pgrst, 'reload schema';
