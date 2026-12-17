-- Admin «مطلوب منك» badges come from the same rule as the list they open (PR #924, journey h3).
--
-- Full CREATE OR REPLACE of the latest definitions (20261210190000_admin_notify_counts_status.sql),
-- with two changes, so a re-run gives the same result and grants are kept:
--  1. pending_teaching_groups: counts PROVIDERS with a pending subject group, the same rows
--     admin_work_queue_provider_ids('pending_teaching_groups') lists (it counted groups).
--  2. new / resubmitted / over-SLA applications: deleted accounts (providers.deleted_at or
--     profiles.deleted_at) are left out of both the badge and its list.

CREATE OR REPLACE FUNCTION public.admin_work_queue_counts()
 RETURNS TABLE(queue text, item_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NULL
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'resubmitted_applications'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NOT NULL
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
  UNION ALL
  SELECT 'applications_over_sla'::text, count(*) FROM public.providers p
    WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL)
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
  -- Counted once in new_service_requests; see the comment above the function.
  SELECT 'pending_services'::text, 0::bigint
  UNION ALL
  SELECT 'pending_teaching_groups'::text, count(*) FROM (
    SELECT 1 FROM public.provider_teaching_capabilities c
    JOIN public.providers p ON p.id = c.provider_id
    WHERE c.status = 'pending' AND p.onboarding_status = 'APPROVED'
      AND c.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
    GROUP BY c.provider_id
  ) groups_pending
  UNION ALL
  SELECT 'pending_documents'::text, count(*) FROM public.provider_documents d
    JOIN public.providers p ON p.id = d.provider_id
    WHERE d.status = 'pending' AND p.onboarding_status = 'APPROVED'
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
  SELECT 'payments_pending_review'::text,
    COALESCE((public.admin_payment_queue_counts() ->> 'decisions_total')::bigint, 0)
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
  SELECT 'elder_visit_reports_needs_doctor'::text,
    (SELECT count(*) FROM public.elder_visit_reports r
      WHERE r.general_condition = 'needs_doctor'
        AND r.created_at > now() - interval '30 days')
  UNION ALL
  SELECT 'tutors_missing_teaching_data'::text,
    (SELECT count(*) FROM public.admin_tutors_missing_teaching_data_ids());
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_work_queue_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_work_queue_counts() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_work_queue_provider_ids(p_queue text)
 RETURNS TABLE(provider_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_queue = 'new_applications' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NULL
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'resubmitted_applications' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL) AND p.resubmitted_at IS NOT NULL
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'applications_over_sla' THEN
    RETURN QUERY SELECT p.id FROM public.providers p
      WHERE p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL)
        AND COALESCE(p.resubmitted_at, p.submitted_at, p.created_at)
          < now() - (public.provider_review_sla_hours() || ' hours')::interval
        AND p.id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue IN ('new_service_requests', 'pending_services') THEN
    RETURN QUERY SELECT DISTINCT ps.provider_id FROM public.provider_services ps
      JOIN public.providers p ON p.id = ps.provider_id
      WHERE ps.status = 'pending' AND p.onboarding_status = 'APPROVED'
        AND ps.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'price_change_requests' THEN
    RETURN QUERY SELECT DISTINCT ps.provider_id FROM public.provider_services ps
      WHERE ps.status = 'approved'
        AND (ps.pending_price_override IS NOT NULL OR ps.pending_online_price_override IS NOT NULL)
        AND ps.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_teaching_groups' THEN
    RETURN QUERY SELECT DISTINCT c.provider_id FROM public.provider_teaching_capabilities c
      JOIN public.providers p ON p.id = c.provider_id
      WHERE c.status = 'pending' AND p.onboarding_status = 'APPROVED'
        AND c.provider_id IN (SELECT identity.provider_id FROM public.admin_provider_identity_ids() identity);
  ELSIF p_queue = 'pending_documents' THEN
    RETURN QUERY SELECT DISTINCT d.provider_id FROM public.provider_documents d
      JOIN public.providers p ON p.id = d.provider_id
      WHERE d.status = 'pending' AND p.onboarding_status = 'APPROVED'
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
$function$;

REVOKE ALL ON FUNCTION public.admin_work_queue_provider_ids(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_work_queue_provider_ids(text) TO authenticated, service_role;
