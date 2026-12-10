-- Admin fixes: review notifications, work-queue counts, admin status box cancel.
--
-- 1. Review notifications. Three admin review actions wrote a reason the user
--    could only find by opening the right screen; nobody was told:
--      - admin_review_provider_document: notify the provider on reject
--        (deep link /pro/documents);
--      - admin_review_provider_certificate: notify the provider on reject and
--        on verify (deep link /pro/setup/certificates);
--      - admin_review_debt_settlement (customer InstaPay receipt for
--        cancellation fees): notify the customer on reject and on approve
--        (deep link /home, where the fee banner lives in the app).
--    The reason is already shown to the user on those screens, so the body
--    carries it, the same way admin_set_provider_service_status does
--    ("، والسبب: ..." / " Reason: ...").
--
-- 2. admin_work_queue_counts / admin_work_queue_provider_ids. Provider cards
--    overlapped: applicants' documents, services and subject groups were
--    counted again next to «طلبات جديدة», and «خدمات تحتاج موافقة» repeated
--    every item of «طلبات خدمات جديدة». Documents, services and groups now
--    count only providers that are already APPROVED (applicants are covered by
--    the application cards), and approved providers' pending services are
--    counted once, as new_service_requests. pending_services stays in the
--    result (the UI expects every key) and is 0.
--
-- 3. admin_set_booking_status('cancelled') skipped cancel_booking's money
--    path: no booking_cancellations record and, when nothing is held yet, the
--    wallet amount reserved at checkout was never returned to the customer.
--    It now does what cancel_booking does for an admin: records the
--    cancellation (role admin, no fee) and, when no money is held, releases
--    the reserved wallet amount. Money that is held stays held and appears in
--    the «استرداد مستحق» payments queue, exactly as after the «إلغاء» button.
--    'completed' already runs the ledger shares (trg_booking_ledger_on_complete
--    fires on every status change to completed).
--
-- Every function keeps its signature, SECURITY DEFINER, search_path, owner
-- and grants (CREATE OR REPLACE keeps owner, ACL and comment). Idempotent.

-- ---------------------------------------------------------------------------
-- 1a. Provider document review
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_provider_document(p_document_id uuid, p_status verification_status, p_reason text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_doc public.provider_documents;
  v_profile_id uuid;
  v_reason text;
  v_body_en text;
  v_body_ar text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid document review status.' USING ERRCODE = '23514';
  END IF;
  IF p_status = 'rejected' AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'A reason is required to reject a document.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_doc FROM public.provider_documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document not found.' USING ERRCODE = '42501'; END IF;

  UPDATE public.provider_documents
  SET status = p_status,
      rejected_reason = CASE WHEN p_status = 'rejected' THEN btrim(p_reason) ELSE NULL END,
      expires_at = CASE WHEN p_status = 'approved' THEN p_expires_at ELSE NULL END,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  WHERE id = p_document_id;

  PERFORM set_config('app.onboarding_internal_call', '1', true);
  PERFORM public.log_provider_onboarding_event(
    v_doc.provider_id, auth.uid(), 'admin',
    CASE WHEN p_status = 'approved' THEN 'document_approved' ELSE 'document_rejected' END,
    NULL, NULL,
    jsonb_build_object(
      'document_id', p_document_id,
      'document_type', v_doc.type::text,
      'expires_at', p_expires_at
    )
  );

  -- Tell the provider why a document was rejected, once per new decision.
  v_reason := btrim(p_reason);
  IF p_status = 'rejected'
     AND (v_doc.status IS DISTINCT FROM 'rejected' OR v_doc.rejected_reason IS DISTINCT FROM v_reason) THEN
    SELECT pr.profile_id INTO v_profile_id FROM public.providers pr WHERE pr.id = v_doc.provider_id;
    IF v_profile_id IS NOT NULL THEN
      v_body_en := 'One of your documents was not accepted. Please upload a new copy. Reason: ' || v_reason;
      v_body_ar := 'لم تتم الموافقة على أحد مستنداتك، ارفع نسخة جديدة، والسبب: ' || v_reason;
      INSERT INTO public.notifications (
        user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
      ) VALUES (
        v_profile_id, 'provider_document_rejected', 'provider',
        'Document rejected', v_body_en,
        'Document rejected', 'تم رفض أحد مستنداتك',
        v_body_en, v_body_ar,
        jsonb_build_object(
          'provider_id', v_doc.provider_id,
          'document_id', p_document_id,
          'document_type', v_doc.type::text,
          'reason', v_reason
        ),
        '/pro/documents'
      );
    END IF;
  END IF;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 1b. Provider certificate review
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_provider_certificate(p_certificate_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS provider_certificates
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_row public.provider_certificates;
  v_old public.provider_certificates;
  v_profile_id uuid;
  v_title text;
  v_type text;
  v_title_en text;
  v_title_ar text;
  v_body_en text;
  v_body_ar text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'ADMIN_ONLY' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('verified', 'rejected', 'pending') THEN
    RAISE EXCEPTION 'INVALID_CERTIFICATE_STATUS' USING ERRCODE = '22023';
  END IF;
  IF p_status = 'rejected' AND length(btrim(COALESCE(p_note, ''))) < 3 THEN
    RAISE EXCEPTION 'CERTIFICATE_REJECT_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_old FROM public.provider_certificates WHERE id = p_certificate_id FOR UPDATE;
  IF v_old.id IS NULL THEN
    RAISE EXCEPTION 'CERTIFICATE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.provider_certificates
     SET status = p_status,
         review_note = NULLIF(btrim(COALESCE(p_note, '')), ''),
         reviewed_by = CASE WHEN p_status = 'pending' THEN NULL ELSE v_uid END,
         reviewed_at = CASE WHEN p_status = 'pending' THEN NULL ELSE now() END
   WHERE id = p_certificate_id
   RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'CERTIFICATE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- Tell the provider the outcome of a new decision (not on a reset to pending).
  IF (p_status = 'verified' AND v_old.status IS DISTINCT FROM 'verified')
     OR (p_status = 'rejected'
         AND (v_old.status IS DISTINCT FROM 'rejected' OR v_old.review_note IS DISTINCT FROM v_row.review_note)) THEN
    SELECT pr.profile_id INTO v_profile_id FROM public.providers pr WHERE pr.id = v_row.provider_id;
    IF v_profile_id IS NOT NULL THEN
      v_title := btrim(v_row.title);
      IF p_status = 'verified' THEN
        v_type := 'provider_certificate_verified';
        v_title_en := 'Certificate verified';
        v_title_ar := 'تم توثيق شهادتك';
        v_body_en := 'Your certificate "' || v_title || '" has been verified.';
        v_body_ar := 'تمت الموافقة على شهادة ' || v_title;
      ELSE
        v_type := 'provider_certificate_rejected';
        v_title_en := 'Certificate not verified';
        v_title_ar := 'لم يتم توثيق شهادتك';
        v_body_en := 'Your certificate "' || v_title || '" was not verified. Reason: ' || v_row.review_note;
        v_body_ar := 'لم تتم الموافقة على شهادة ' || v_title || '، والسبب: ' || v_row.review_note;
      END IF;
      INSERT INTO public.notifications (
        user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
      ) VALUES (
        v_profile_id, v_type, 'provider',
        v_title_en, v_body_en,
        v_title_en, v_title_ar,
        v_body_en, v_body_ar,
        jsonb_build_object(
          'provider_id', v_row.provider_id,
          'certificate_id', v_row.id,
          'status', p_status,
          'reason', v_row.review_note
        ),
        '/pro/setup/certificates'
      );
    END IF;
  END IF;

  RETURN v_row;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 1c. Customer fee-payment receipt review
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_debt_settlement(p_settlement_id uuid, p_approve boolean, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_s public.customer_debt_settlements%ROWTYPE;
  v_customer_id uuid;
  v_after public.customer_debt_settlements%ROWTYPE;
  v_amount_txt text;
  v_type text;
  v_title_en text;
  v_title_ar text;
  v_body_en text;
  v_body_ar text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  SELECT customer_id INTO v_customer_id
  FROM public.customer_debt_settlements WHERE id = p_settlement_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement not found.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.lock_customer_debts(v_customer_id);
  SELECT * INTO v_s FROM public.customer_debt_settlements WHERE id = p_settlement_id FOR UPDATE;
  IF v_s.status <> 'pending_review' THEN
    RAISE EXCEPTION 'This payment is not waiting for review.' USING ERRCODE = '23514';
  END IF;
  IF NOT p_approve AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'A reason is required to reject.' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('app.audit_reason', COALESCE(NULLIF(btrim(p_reason), ''), 'Debt settlement confirmed'), true);
  UPDATE public.customer_debt_settlements
  SET status = CASE WHEN p_approve THEN 'paid' ELSE 'rejected' END,
      reviewed_at = now(), reviewed_by = auth.uid(),
      rejection_reason = CASE WHEN p_approve THEN NULL ELSE btrim(p_reason) END,
      updated_at = now()
  WHERE id = v_s.id;
  IF p_approve THEN
    PERFORM public.settle_customer_debts(v_s.id, auth.uid());
  END IF;

  -- Tell the customer the outcome of their InstaPay receipt.
  SELECT * INTO v_after FROM public.customer_debt_settlements WHERE id = v_s.id;
  IF NOT p_approve THEN
    v_type := 'fee_payment_rejected';
    v_title_en := 'Receipt not confirmed';
    v_title_ar := 'لم يتم تأكيد إيصال التحويل';
    v_body_en := 'We could not confirm the transfer receipt you sent. Reason: ' || btrim(p_reason);
    v_body_ar := 'لم نتمكن من تأكيد إيصال التحويل الذي أرسلته، والسبب: ' || btrim(p_reason);
  ELSIF COALESCE(v_after.needs_refund, false) AND COALESCE(v_after.refund_amount, 0) > 0 THEN
    v_amount_txt := rtrim(rtrim(to_char(v_after.refund_amount, 'FM999999990.00'), '0'), '.');
    v_type := 'fee_payment_confirmed';
    v_title_en := 'Transfer received';
    v_title_ar := 'استلمنا تحويلك';
    v_body_en := 'We checked your transfer receipt. Famy will return EGP ' || v_amount_txt
      || ' to you because it was more than the fees due.';
    v_body_ar := 'راجعنا إيصال التحويل، وسيعيد إليك فريق فامي ' || v_amount_txt
      || ' ج.م لأنها زادت عن الرسوم المستحقة';
  ELSE
    v_type := 'fee_payment_confirmed';
    v_title_en := 'Fee payment confirmed';
    v_title_ar := 'تم تأكيد دفع الرسوم';
    v_body_en := 'We checked your transfer receipt and your cancellation fees are now paid.';
    v_body_ar := 'راجعنا إيصال التحويل، وتم سداد رسوم الإلغاء المستحقة عليك';
  END IF;
  INSERT INTO public.notifications (
    user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
  ) VALUES (
    v_s.customer_id, v_type, 'system',
    v_title_en, v_body_en,
    v_title_en, v_title_ar,
    v_body_en, v_body_ar,
    jsonb_build_object(
      'settlement_id', v_s.id,
      'amount', v_s.amount,
      'approved', p_approve,
      'reason', CASE WHEN p_approve THEN NULL ELSE btrim(p_reason) END,
      'refund_amount', CASE WHEN COALESCE(v_after.needs_refund, false) THEN v_after.refund_amount END
    ),
    '/home'
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2a. Work queue counts
-- ---------------------------------------------------------------------------
-- What each provider count means:
--   new_applications         applications waiting (SUBMITTED / UNDER_REVIEW), first submission
--   resubmitted_applications applications waiting, sent again after changes
--   applications_over_sla    waiting applications older than the review SLA
--   new_service_requests     pending services of APPROVED providers (one per service);
--                            the only count for service approvals
--   price_change_requests    approved services with a pending price change
--   pending_services         always 0: kept so the UI keeps every key; approved
--                            providers' services are in new_service_requests and
--                            applicants' services are reviewed with the application
--   pending_teaching_groups  pending subject groups of APPROVED providers
--   pending_documents        pending documents of APPROVED providers
--   pending_certificates     providers with a certificate waiting for review
--   documents_expiring_soon  approved documents expiring within 30 days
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
  -- Counted once in new_service_requests; see the comment above the function.
  SELECT 'pending_services'::text, 0::bigint
  UNION ALL
  SELECT 'pending_teaching_groups'::text, count(*) FROM (
    SELECT 1 FROM public.provider_teaching_capabilities c
    JOIN public.providers p ON p.id = c.provider_id
    WHERE c.status = 'pending' AND p.onboarding_status = 'APPROVED'
      AND c.provider_id IN (SELECT provider_id FROM public.admin_provider_identity_ids())
    GROUP BY c.provider_id, c.service_id, c.subject_id, c.curriculum_id,
      c.session_duration_min, c.session_price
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

-- ---------------------------------------------------------------------------
-- 2b. Work queue provider lists: same scope as the counts. pending_services
--     lists approved providers with pending services (the old card link keeps
--     working, without applicants).
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 3. Admin status box: cancel follows cancel_booking's admin money path
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_booking_status(p_booking_id uuid, p_status booking_status, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_booking public.bookings;
  v_reason RECORD;
  v_allowed_targets CONSTANT public.booking_status[] := ARRAY[
    'confirmed', 'on_the_way', 'arrived', 'arrival_confirmed',
    'in_progress', 'completion_requested', 'completed', 'cancelled'
  ]::public.booking_status[];
  v_lifecycle CONSTANT public.booking_status[] := ARRAY[
    'pending', 'confirmed', 'on_the_way', 'arrived', 'arrival_confirmed',
    'in_progress', 'completion_requested', 'completed'
  ]::public.booking_status[];
BEGIN
  IF v_uid IS NULL OR public.has_role(v_uid, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF p_booking_id IS NULL THEN
    RAISE EXCEPTION 'Booking is required.' USING ERRCODE = '23514';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required.' USING ERRCODE = '23514';
  END IF;
  IF p_status IS NULL OR NOT (p_status = ANY (v_allowed_targets)) THEN
    RAISE EXCEPTION 'Invalid booking status.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;
  IF v_booking.status IN ('disputed', 'no_show', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'This booking can no longer be changed.' USING ERRCODE = '23514';
  END IF;

  -- Same or later in lifecycle order. cancelled is always allowed from a
  -- non-terminal source.
  IF p_status IS DISTINCT FROM 'cancelled' THEN
    IF array_position(v_lifecycle, p_status) IS NULL
       OR array_position(v_lifecycle, v_booking.status) IS NULL
       OR array_position(v_lifecycle, p_status) < array_position(v_lifecycle, v_booking.status)
    THEN
      RAISE EXCEPTION 'Booking status can only move forward or stay the same.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  PERFORM set_config('app.admin_override_in_progress', 'on', true);
  PERFORM set_config('app.audit_reason', btrim(p_reason), true);
  -- Keep the cancel_booking() guard unchanged: pending/confirmed still need
  -- this GUC, which cancel_booking() also sets.
  IF p_status = 'cancelled' AND v_booking.status IN ('pending', 'confirmed') THEN
    PERFORM set_config('app.cancellation_in_progress', 'on', true);
  END IF;

  UPDATE public.bookings
  SET status = p_status
  WHERE id = p_booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;

  -- 'completed': trg_booking_ledger_on_complete applies the ledger shares.
  -- 'cancelled': the same admin path as cancel_booking(): record the
  -- cancellation (admin, no fee) and, when Famy holds no money yet, return
  -- the wallet amount reserved at checkout. Held money stays held and shows
  -- as a refund due in the payments queue, as after the «إلغاء» button.
  IF p_status = 'cancelled' THEN
    SELECT * INTO v_reason FROM public.cancellation_reasons WHERE code = 'admin_other' LIMIT 1;
    INSERT INTO public.booking_cancellations (
      booking_id, previous_status, cancelled_by_user_id, cancelled_by_role,
      reason_id, reason_code, reason_name_en, reason_name_ar, note, cancellation_fee
    ) VALUES (
      p_booking_id, v_booking.status, v_uid, 'admin',
      v_reason.id, 'admin_other',
      COALESCE(v_reason.name_en, 'Other (support intervention)'),
      COALESCE(v_reason.name_ar, 'سبب آخر (الدعم)'),
      btrim(p_reason), 0
    )
    ON CONFLICT (booking_id) DO NOTHING;

    IF NOT public.booking_money_held(p_booking_id) THEN
      PERFORM public.restore_customer_wallet_checkout_debit(p_booking_id);
    END IF;
  END IF;
END;
$function$;
