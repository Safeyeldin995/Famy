-- A rejected item must not strand the provider (admin pre-launch fixes, item 2).
--
-- Before: rejecting a document, a service or a teaching group of an application
-- in review (SUBMITTED / UNDER_REVIEW) notified the provider at once («ارفع
-- نسخة جديدة»), but the application stayed in review, where
-- provider_onboarding_editable() does not let the provider change anything.
--
-- Now, while the application is in review, these three RPCs record the decision
-- and send no notification. The provider hears about every rejected item, with
-- its reason, in the one notification «اطلب تعديل» sends: the admin page builds
-- the change request reason from the rejected items, and
-- admin_review_provider_section('request_changes') moves the application to
-- NEEDS_CHANGES, where the provider can fix them. If the admin approves instead
-- (partial approval), the approval notification names only what was approved
-- (admin_provider_onboarding_action lists approved services and groups only).
--
-- Unchanged: decisions on approved providers (new service requests, new
-- documents, new subject groups) and on NEEDS_CHANGES applications still notify
-- at once; certificate decisions still notify at once (the provider can replace
-- a certificate at any time). No status, money or RLS rule changes: only the
-- condition around the notification INSERT.
--
-- Each function is patched in place from its live definition (the bodies carry
-- the Arabic copy patched in place by 20261205160000_msa_arabic_copy.sql).
-- A pair replaces the exact text 'old' with 'new'. When 'old' is missing, 'new'
-- must already be there (re-run), otherwise the migration fails loudly.
-- CREATE OR REPLACE keeps the existing grants. Safe to re-run.

DO $do$
DECLARE
  r record;
  pair text[];
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT fn, array_agg(ARRAY[old_text, new_text] ORDER BY ord) AS pairs
      FROM (VALUES
    -- Service rejected during review: no notification yet (approval already returned here).
    (1, 'admin_set_provider_service_status(uuid,text,text)',
     $old$  IF p_status = 'approved' AND v_provider.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') THEN RETURN; END IF;$old$,
     $new$  -- In review, the provider hears about rejected items with «اطلب تعديل» (20261223100000).
  IF v_provider.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') THEN RETURN; END IF;$new$),
    -- Teaching group rejected during review: the same.
    (2, 'admin_review_teaching_group(uuid[],text,text)',
     $old$  IF p_status = 'approved' AND v_provider.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') THEN RETURN; END IF;$old$,
     $new$  -- In review, the provider hears about rejected items with «اطلب تعديل» (20261223100000).
  IF v_provider.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW') THEN RETURN; END IF;$new$),
    -- Document rejected during review: the same.
    (3, 'admin_review_provider_document(uuid,verification_status,text,timestamp with time zone)',
     $old$  IF p_status = 'rejected'
     AND (v_doc.status IS DISTINCT FROM 'rejected' OR v_doc.rejected_reason IS DISTINCT FROM v_reason) THEN$old$,
     $new$  -- In review, the provider hears about rejected items with «اطلب تعديل» (20261223100000).
  IF p_status = 'rejected'
     AND NOT EXISTS (
       SELECT 1 FROM public.providers rp
       WHERE rp.id = v_doc.provider_id AND rp.onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW')
     )
     AND (v_doc.status IS DISTINCT FROM 'rejected' OR v_doc.rejected_reason IS DISTINCT FROM v_reason) THEN$new$)
      ) AS t(ord, fn, old_text, new_text)
     GROUP BY fn
  LOOP
    v_def := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    v_new := v_def;
    FOREACH pair SLICE 1 IN ARRAY r.pairs LOOP
      IF position(pair[1] IN v_new) > 0 THEN
        v_new := replace(v_new, pair[1], pair[2]);
      ELSIF position(pair[2] IN v_new) = 0 THEN
        RAISE EXCEPTION 'item rejection notify: text not found in %', r.fn;
      END IF;
    END LOOP;
    IF v_new <> v_def THEN
      EXECUTE v_new;
    END IF;
  END LOOP;
END
$do$;
