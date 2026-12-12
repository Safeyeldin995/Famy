-- ============================================================
-- Provider review fields cannot be set on INSERT.
--
-- 1) provider_documents
--    docs_self_insert lets a provider INSERT their own document rows while the
--    application is editable, but the review-field guard
--    (tg_guard_provider_document_review_fields) is BEFORE UPDATE only. A
--    provider could therefore INSERT a row with status = 'approved' through
--    PostgREST, which made provider_required_documents_approved() and
--    provider_elder_care_nurse_verified() true with no admin review.
--
--    New BEFORE INSERT trigger: unless the caller is an admin (has_role, as the
--    UPDATE guard checks), service_role, or a direct database session with no
--    JWT (migrations, seeds), the row always starts as an unreviewed upload:
--    status = 'pending' and every review/admin field cleared
--    (reviewed_by, reviewed_at, rejected_reason, expires_at, notes).
--    expires_at is set only by admin_review_provider_document on approval;
--    notes is internal and never shown to providers.
--    The same trigger refuses, for those callers, a storage_path outside the
--    provider's own folder (provider_id || '/').
--    The provider upload RPC (provider_finalize_document_upload) already
--    inserts 'pending' with no review fields in the provider's folder, so it
--    is unaffected; admin and service inserts keep the values they send.
--
--    docs_self_insert is dropped as well. No client inserts documents
--    directly: web and mobile go through provider_prepare_document_upload and
--    provider_finalize_document_upload (SECURITY DEFINER), which check the
--    folder, provider_may_upload_document and replace the old row of the same
--    type. A direct insert skipped all three. The trigger stays as defense in
--    depth for any SECURITY DEFINER path called with a provider JWT.
--
-- 2) providers
--    providers_self_upsert (INSERT, profile_id = auth.uid()) let any signed-in
--    user without a provider row INSERT one directly with
--    onboarding_status = 'APPROVED', is_verified = true, is_top_pro = true,
--    while tg_guard_provider_onboarding_fields is BEFORE UPDATE only. No web or
--    mobile client inserts providers directly: rows are created by
--    provider_start_onboarding / create_provider_profile (SECURITY DEFINER,
--    provider role required, always DRAFT and unverified). The self-insert
--    policy is removed; admin (providers_admin_all) and service_role inserts
--    are unchanged.
--
-- 3) provider_storage_file_deletable (latest: 20261130190000_r5_admin_fixes)
--    It protected only files behind a verified provider_certificates row, so
--    a provider whose application was editable again (NEEDS_CHANGES) could
--    delete the file behind an approved provider_documents row and upload a
--    different file at the same path, swapping what the admin approved. It
--    now also returns false, for the provider-documents bucket, when an
--    approved provider_documents row has storage_path = p_name, or when a
--    provider_requirement_fulfillments row with status 'passed' or 'waived'
--    has evidence_storage_path = p_name (requirement evidence lives in the
--    same bucket). Pending, rejected and failed files stay deletable as
--    before, and re-upload is unaffected because
--    provider_prepare_document_upload and the evidence upload always use a
--    new path.
--    The storage DELETE policy "Providers can delete own documents" already
--    calls this helper for bucket 'provider-documents'; there is no UPDATE
--    policy for that bucket, so a file cannot be overwritten in place.
--
-- No data is changed. Safe to re-run.
-- ============================================================

CREATE OR REPLACE FUNCTION public.tg_guard_provider_document_insert_review_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role'
     OR (auth.uid() IS NULL AND auth.role() IS NULL)
     OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.storage_path IS NULL
     OR NEW.storage_path ~ '\.\.'
     OR left(NEW.storage_path, length(NEW.provider_id::text) + 1) <> NEW.provider_id::text || '/' THEN
    RAISE EXCEPTION 'Invalid document path.' USING ERRCODE = '42501';
  END IF;

  NEW.status := 'pending';
  NEW.reviewed_by := NULL;
  NEW.reviewed_at := NULL;
  NEW.rejected_reason := NULL;
  NEW.expires_at := NULL;
  NEW.notes := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_guard_provider_document_insert_review_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_provider_document_insert_review_fields ON public.provider_documents;
CREATE TRIGGER trg_guard_provider_document_insert_review_fields
  BEFORE INSERT ON public.provider_documents
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_provider_document_insert_review_fields();

DROP POLICY IF EXISTS providers_self_upsert ON public.providers;

DROP POLICY IF EXISTS docs_self_insert ON public.provider_documents;

-- Definer so the document and certificate lookups aren't hidden by the
-- caller's RLS. Rules:
--   * own folder only;
--   * a file behind a verified certificate, an approved provider document or
--     a passed or waived requirement fulfillment is never deletable by the
--     provider;
--   * otherwise deletable while onboarding is editable, or (credentials) while
--     the certificate using it is still pending or rejected.
-- Admins never delete these files from the API; account deletion runs with the
-- service role and is not affected.
CREATE OR REPLACE FUNCTION public.provider_storage_file_deletable(p_bucket text, p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.providers p
    WHERE p.profile_id = auth.uid()
      AND p.id::text = (storage.foldername(p_name))[1]
      AND NOT EXISTS (
        SELECT 1 FROM public.provider_certificates c
        WHERE c.provider_id = p.id AND c.file_path = p_name AND c.status = 'verified'
      )
      AND NOT (
        p_bucket = 'provider-documents'
        AND EXISTS (
          SELECT 1 FROM public.provider_documents d
          WHERE d.provider_id = p.id AND d.storage_path = p_name AND d.status = 'approved'
        )
      )
      AND NOT (
        p_bucket = 'provider-documents'
        AND EXISTS (
          SELECT 1 FROM public.provider_requirement_fulfillments f
          WHERE f.provider_id = p.id
            AND f.evidence_storage_path = p_name
            AND f.status IN ('passed', 'waived')
        )
      )
      AND (
        public.provider_onboarding_editable(p.onboarding_status)
        OR (
          p_bucket = 'provider-credentials'
          AND EXISTS (
            SELECT 1 FROM public.provider_certificates c
            WHERE c.provider_id = p.id AND c.file_path = p_name AND c.status <> 'verified'
          )
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION public.provider_storage_file_deletable(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_storage_file_deletable(text, text) TO authenticated;
