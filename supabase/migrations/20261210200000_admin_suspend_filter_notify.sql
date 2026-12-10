-- Restores the suspension fixes that were dropped from 20261210190000 before it
-- was applied (Production has 20261210190000 without them).
--
-- 4. admin_providers_list: «موقوف» now means onboarding_status = 'SUSPENDED'.
--    Suspension goes through admin_provider_onboarding_action('suspend'),
--    which also clears is_verified, so the old test (is_active false AND
--    is_verified true) matched nobody. «قيد المراجعة» and «موثق» exclude
--    SUSPENDED explicitly.
--
-- 5. admin_provider_onboarding_action: the provider is notified on 'suspend'
--    (with the public reason) and on 'unsuspend', like approve and reject.
--

-- ---------------------------------------------------------------------------
-- 4. Provider list filters: suspended = onboarding_status SUSPENDED
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_providers_list(p_query text, p_filter text, p_queue text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_query text := btrim(COALESCE(p_query, ''));
  v_filter text := lower(btrim(COALESCE(p_filter, 'all')));
  v_queue text := NULLIF(btrim(COALESCE(p_queue, '')), '');
  v_limit int := GREATEST(1, LEAST(COALESCE(p_limit, 50), 300));
  v_offset int := GREATEST(COALESCE(p_offset, 0), 0);
  v_total bigint;
  v_items jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  IF v_filter NOT IN ('all', 'pending', 'verified', 'suspended') THEN
    RAISE EXCEPTION 'Invalid provider filter.' USING ERRCODE = '23514';
  END IF;

  WITH base AS (
    SELECT
      p.*,
      to_jsonb(pr) AS profile,
      CASE WHEN rs.provider_id IS NOT NULL THEN to_jsonb(rs) END AS ratings,
      CASE WHEN ts.provider_id IS NOT NULL THEN to_jsonb(ts) END AS trust
    FROM public.providers p
    INNER JOIN public.admin_provider_identity_ids() api ON api.provider_id = p.id
    INNER JOIN public.profiles pr ON pr.id = p.profile_id
    LEFT JOIN public.ratings_summary rs ON rs.provider_id = p.id
    LEFT JOIN public.trust_scores ts ON ts.provider_id = p.id
    WHERE
      CASE
        WHEN v_queue IS NULL THEN true
        ELSE p.id IN (
          SELECT wq.provider_id
          FROM public.admin_work_queue_provider_ids(v_queue) wq
        )
      END
      AND (
        v_filter = 'all'
        OR (v_filter = 'pending'
          AND p.is_verified IS NOT TRUE
          AND p.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CHANGES')
          AND p.onboarding_status IS DISTINCT FROM 'SUSPENDED')
        OR (v_filter = 'verified' AND p.is_verified IS TRUE AND p.is_active IS TRUE
          AND p.onboarding_status IS DISTINCT FROM 'SUSPENDED')
        OR (v_filter = 'suspended' AND p.onboarding_status = 'SUSPENDED')
      )
  ),
  filtered AS (
    SELECT *
    FROM base b
    WHERE v_query = ''
       OR COALESCE(b.profile->>'full_name', '') ILIKE '%' || v_query || '%'
       OR COALESCE(b.profile->>'phone', '') ILIKE '%' || v_query || '%'
       OR b.id::text ILIKE '%' || v_query || '%'
  ),
  page AS (
    SELECT *
    FROM filtered f
    -- Review queues are worked oldest-waiting first (same order the client used before paging).
    ORDER BY
      CASE WHEN v_queue IN ('new_applications', 'resubmitted_applications', 'applications_over_sla', 'pending_documents')
        THEN COALESCE(f.resubmitted_at, f.submitted_at, f.created_at) END ASC NULLS LAST,
      f.created_at DESC,
      f.id DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    (SELECT count(*) FROM filtered),
    COALESCE((
      SELECT jsonb_agg(
        (to_jsonb(pg) - 'profile' - 'ratings' - 'trust')
        || jsonb_build_object(
          'profile', pg.profile,
          'ratings', pg.ratings,
          'trust', pg.trust
        )
        ORDER BY
          CASE WHEN v_queue IN ('new_applications', 'resubmitted_applications', 'applications_over_sla', 'pending_documents')
            THEN COALESCE(pg.resubmitted_at, pg.submitted_at, pg.created_at) END ASC NULLS LAST,
          pg.created_at DESC,
          pg.id DESC
      )
      FROM page pg
    ), '[]'::jsonb)
  INTO v_total, v_items;

  RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Onboarding actions: notify on suspend and unsuspend
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_provider_onboarding_action(p_provider_id uuid, p_action text, p_reason_code text DEFAULT NULL::text, p_reason_public text DEFAULT NULL::text, p_notes_internal text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_provider public.providers;
  v_new_status public.provider_onboarding_status;
  v_completion jsonb;
  v_body_en text;
  v_body_ar text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_provider FROM public.providers WHERE id = p_provider_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Provider not found.' USING ERRCODE = '42501'; END IF;

  IF p_action = 'start_review' THEN
    IF v_provider.onboarding_status <> 'SUBMITTED' THEN
      RAISE EXCEPTION 'Only submitted applications can enter review.' USING ERRCODE = '23514';
    END IF;
    v_new_status := 'UNDER_REVIEW';
  ELSIF p_action = 'approve' THEN
    IF v_provider.onboarding_status NOT IN ('SUBMITTED', 'UNDER_REVIEW') THEN
      RAISE EXCEPTION 'Only submitted or in-review applications can be approved.' USING ERRCODE = '23514';
    END IF;
    v_completion := public.provider_onboarding_completion(p_provider_id);
    IF NOT COALESCE((v_completion->>'complete')::boolean, false) THEN
      RAISE EXCEPTION 'Application is incomplete and cannot be approved.' USING ERRCODE = '23514';
    END IF;
    IF NOT public.provider_required_documents_approved(p_provider_id) THEN
      RAISE EXCEPTION 'Required identity documents must be approved before provider approval.' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.provider_documents d
      WHERE d.provider_id = p_provider_id AND d.type IN ('id_card_front', 'id_card_back') AND d.status = 'rejected'
    ) THEN
      RAISE EXCEPTION 'Rejected required documents must be replaced and approved.' USING ERRCODE = '23514';
    END IF;
    v_new_status := 'APPROVED';
  ELSIF p_action = 'request_changes' THEN
    IF v_provider.onboarding_status NOT IN ('SUBMITTED', 'UNDER_REVIEW') THEN
      RAISE EXCEPTION 'Invalid status for requesting changes.' USING ERRCODE = '23514';
    END IF;
    IF p_reason_code IS NULL OR btrim(p_reason_code) = '' OR p_reason_public IS NULL OR btrim(p_reason_public) = '' THEN
      RAISE EXCEPTION 'A reason is required to request changes.' USING ERRCODE = '23514';
    END IF;
    v_new_status := 'NEEDS_CHANGES';
  ELSIF p_action = 'request_updated_details' THEN
    IF v_provider.profile_id = v_uid THEN
      RAISE EXCEPTION 'Administrators cannot request updated details for their own provider profile.' USING ERRCODE = '42501';
    END IF;
    IF v_provider.onboarding_status <> 'APPROVED' THEN
      RAISE EXCEPTION 'Only approved providers can be asked for updated details.' USING ERRCODE = '23514';
    END IF;
    IF p_reason_code IS NULL OR btrim(p_reason_code) = '' OR p_reason_public IS NULL OR btrim(p_reason_public) = '' THEN
      RAISE EXCEPTION 'A reason is required to request updated details.' USING ERRCODE = '23514';
    END IF;
    v_new_status := 'NEEDS_CHANGES';
  ELSIF p_action = 'reject' THEN
    IF v_provider.onboarding_status NOT IN ('SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CHANGES') THEN
      RAISE EXCEPTION 'Invalid status for rejection.' USING ERRCODE = '23514';
    END IF;
    IF p_reason_code IS NULL OR btrim(p_reason_code) = '' OR p_reason_public IS NULL OR btrim(p_reason_public) = '' THEN
      RAISE EXCEPTION 'A reason is required to reject an application.' USING ERRCODE = '23514';
    END IF;
    v_new_status := 'REJECTED';
  ELSIF p_action = 'suspend' THEN
    IF v_provider.onboarding_status <> 'APPROVED' THEN
      RAISE EXCEPTION 'Only approved providers can be suspended.' USING ERRCODE = '23514';
    END IF;
    IF p_reason_code IS NULL OR btrim(p_reason_code) = '' OR p_reason_public IS NULL OR btrim(p_reason_public) = '' THEN
      RAISE EXCEPTION 'A reason is required to suspend a provider.' USING ERRCODE = '23514';
    END IF;
    v_new_status := 'SUSPENDED';
  ELSIF p_action = 'unsuspend' THEN
    IF v_provider.onboarding_status <> 'SUSPENDED' THEN
      RAISE EXCEPTION 'Only suspended providers can be unsuspended.' USING ERRCODE = '23514';
    END IF;
    v_new_status := 'APPROVED';
  ELSE
    RAISE EXCEPTION 'Unknown onboarding action.' USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.audit_reason', COALESCE(btrim(p_reason_public), ''), true);
  PERFORM set_config('app.onboarding_internal_call', '1', true);
  PERFORM public.apply_provider_onboarding_status(
    p_provider_id, v_new_status, v_uid, 'admin', p_action,
    p_reason_code, p_reason_public, p_notes_internal, '{}'::jsonb
  );

  IF p_action = 'approve' THEN
    -- One item per teaching group, not per grade. Prefer subjects before generic service names.
    WITH approved_items AS (
      SELECT DISTINCT 0 AS kind,
        cap.service_id::text || ':' || cap.subject_id::text || ':' || cap.curriculum_id::text AS item_key,
        COALESCE(NULLIF(btrim(sub.name_ar), ''), 'مادة') || ' (' ||
          COALESCE(NULLIF(btrim(cur.name_ar), ''), 'منهج') || ')' AS label_ar,
        sub.name_en || ' (' || cur.name_en || ')' AS label_en
      FROM public.provider_teaching_capabilities cap
      JOIN public.teaching_subjects sub ON sub.id = cap.subject_id
      JOIN public.teaching_curricula cur ON cur.id = cap.curriculum_id
      WHERE cap.provider_id = p_provider_id AND cap.status = 'approved'
      UNION ALL
      SELECT 1, s.id::text, COALESCE(NULLIF(btrim(s.name_ar), ''), 'خدمة'), s.name_en
      FROM public.provider_services ps JOIN public.services s ON s.id = ps.service_id
      WHERE ps.provider_id = p_provider_id AND ps.status = 'approved'
    ), ranked_items AS (
      SELECT *, row_number() OVER (ORDER BY kind, label_ar, item_key) AS position
      FROM approved_items
    )
    SELECT
      'Your application is approved! Customers can now find you.' ||
        COALESCE(' Approved: ' || string_agg(label_en, ', ' ORDER BY position) FILTER (WHERE position <= 5), '') ||
        CASE WHEN count(*) > 5 THEN ', and more' ELSE '' END,
      'تمت الموافقة على طلبك، وأصبحت ظاهرا للعملاء' ||
        COALESCE('، والمعتمد: ' || string_agg(label_ar, '، ' ORDER BY position) FILTER (WHERE position <= 5), '') ||
        CASE WHEN count(*) > 5 THEN '، وغيرها' ELSE '' END
    INTO v_body_en, v_body_ar
    FROM ranked_items;
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      v_provider.profile_id, 'provider_onboarding_approved', 'provider',
      'Application approved', v_body_en,
      'Application approved', 'تمت الموافقة على طلبك، وأصبحت ظاهرا للعملاء',
      v_body_en, v_body_ar,
      jsonb_build_object('provider_id', p_provider_id, 'action', p_action),
      '/pro/onboarding'
    );
  ELSIF p_action = 'reject' THEN
    v_body_en := 'Your provider application was not approved.'
      || CASE WHEN p_reason_public IS NOT NULL AND btrim(p_reason_public) <> '' THEN ' ' || btrim(p_reason_public) ELSE '' END;
    v_body_ar := 'لم يقبل طلبك'
      || CASE WHEN p_reason_public IS NOT NULL AND btrim(p_reason_public) <> '' THEN ' ' || btrim(p_reason_public) ELSE '' END;
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      v_provider.profile_id, 'provider_onboarding_rejected', 'provider',
      'Application rejected', v_body_en,
      'Application rejected', 'لم يقبل طلبك',
      v_body_en, v_body_ar,
      jsonb_build_object('provider_id', p_provider_id, 'action', p_action, 'reason_public', btrim(p_reason_public)),
      '/pro/onboarding'
    );
  ELSIF p_action = 'request_changes' THEN
    v_body_en := 'Your provider application needs changes.'
      || CASE WHEN p_reason_public IS NOT NULL AND btrim(p_reason_public) <> '' THEN ' ' || btrim(p_reason_public) ELSE '' END;
    v_body_ar := 'يحتاج طلبك إلى بعض التعديلات'
      || CASE WHEN p_reason_public IS NOT NULL AND btrim(p_reason_public) <> '' THEN ' ' || btrim(p_reason_public) ELSE '' END;
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      v_provider.profile_id, 'provider_onboarding_needs_changes', 'provider',
      'Changes requested', v_body_en,
      'Changes requested', 'يحتاج طلبك إلى تعديل',
      v_body_en, v_body_ar,
      jsonb_build_object('provider_id', p_provider_id, 'action', p_action, 'reason_public', btrim(p_reason_public)),
      '/pro/onboarding'
    );
  ELSIF p_action = 'suspend' THEN
    -- A public reason is required above, so the provider always learns why.
    v_body_en := 'Your provider account is suspended, and customers cannot book you for now. Reason: '
      || btrim(p_reason_public);
    v_body_ar := 'تم إيقاف حسابك كمقدم خدمة مؤقتا، ولا يمكن للعملاء حجزك الآن، والسبب: '
      || btrim(p_reason_public);
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      v_provider.profile_id, 'provider_suspended', 'provider',
      'Account suspended', v_body_en,
      'Account suspended', 'تم إيقاف حسابك مؤقتا',
      v_body_en, v_body_ar,
      jsonb_build_object('provider_id', p_provider_id, 'action', p_action, 'reason_public', btrim(p_reason_public)),
      '/pro/onboarding'
    );
  ELSIF p_action = 'unsuspend' THEN
    v_body_en := 'Your provider account is active again, and customers can book you.';
    v_body_ar := 'أعدنا تفعيل حسابك، وأصبحت ظاهرا للعملاء مرة أخرى';
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      v_provider.profile_id, 'provider_unsuspended', 'provider',
      'Account active again', v_body_en,
      'Account active again', 'تم تفعيل حسابك',
      v_body_en, v_body_ar,
      jsonb_build_object('provider_id', p_provider_id, 'action', p_action),
      '/pro'
    );
  END IF;
END;
$function$;
