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
--    The provider upload RPC (provider_finalize_document_upload) already
--    inserts 'pending' with no review fields, so it is unaffected; admin and
--    service inserts keep the values they send.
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
