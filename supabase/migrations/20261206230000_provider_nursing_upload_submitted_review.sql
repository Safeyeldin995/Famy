-- Elder-care applicants may upload nursing credentials while the application is
-- in review (SUBMITTED / UNDER_REVIEW) as well as after approval when adding elder care.

CREATE OR REPLACE FUNCTION public.provider_may_upload_document(
  p_onboarding_status public.provider_onboarding_status,
  p_type public.document_type
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT
    public.provider_onboarding_editable(p_onboarding_status)
    OR (
      p_onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW')
      AND p_type = 'profile_photo'
    )
    OR (
      p_onboarding_status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED')
      AND p_type IN ('nursing_syndicate_card', 'nursing_qualification')
    );
$$;

CREATE OR REPLACE FUNCTION public.provider_prepare_document_upload(
  p_type public.document_type,
  p_content_type text,
  p_size_bytes bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider public.providers;
  v_ext text;
  v_path text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'provider') THEN
    RAISE EXCEPTION 'Provider authorization required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_provider FROM public.providers WHERE profile_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Provider profile not found.' USING ERRCODE = '42501'; END IF;
  IF NOT public.provider_may_upload_document(v_provider.onboarding_status, p_type) THEN
    RAISE EXCEPTION 'Application is not editable in the current status.' USING ERRCODE = '42501';
  END IF;
  IF p_size_bytes <= 0 OR p_size_bytes > 10485760 THEN
    RAISE EXCEPTION 'File size must be between 1 byte and 10 MB.' USING ERRCODE = '23514';
  END IF;
  IF p_content_type NOT IN ('image/jpeg','image/png','image/jpg','application/pdf') THEN
    RAISE EXCEPTION 'Unsupported file type.' USING ERRCODE = '23514';
  END IF;

  v_ext := CASE
    WHEN p_content_type = 'application/pdf' THEN 'pdf'
    WHEN p_content_type IN ('image/png') THEN 'png'
    ELSE 'jpg'
  END;
  v_path := v_provider.id::text || '/' || p_type::text || '-' || gen_random_uuid()::text || '.' || v_ext;

  RETURN jsonb_build_object('path', v_path, 'bucket', 'provider-documents');
END;
$$;

CREATE OR REPLACE FUNCTION public.provider_finalize_document_upload(
  p_path text,
  p_type public.document_type
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider public.providers;
  v_doc_id uuid;
  v_old record;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'provider') THEN
    RAISE EXCEPTION 'Provider authorization required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_provider FROM public.providers WHERE profile_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Provider profile not found.' USING ERRCODE = '42501'; END IF;
  IF NOT public.provider_may_upload_document(v_provider.onboarding_status, p_type) THEN
    RAISE EXCEPTION 'Application is not editable in the current status.' USING ERRCODE = '42501';
  END IF;
  IF p_path IS NULL OR p_path ~ '\.\.' OR NOT p_path LIKE v_provider.id::text || '/%' THEN
    RAISE EXCEPTION 'Invalid document path.' USING ERRCODE = '23514';
  END IF;

  FOR v_old IN
    SELECT id, storage_path FROM public.provider_documents
    WHERE provider_id = v_provider.id AND type = p_type
  LOOP
    DELETE FROM public.provider_documents WHERE id = v_old.id;
  END LOOP;

  INSERT INTO public.provider_documents (provider_id, type, storage_path, status)
  VALUES (v_provider.id, p_type, p_path, 'pending')
  RETURNING id INTO v_doc_id;

  PERFORM set_config('app.onboarding_internal_call', '1', true);
  PERFORM public.log_provider_onboarding_event(
    v_provider.id, v_uid, 'provider', 'document_uploaded', v_provider.onboarding_status, v_provider.onboarding_status,
    jsonb_build_object('document_type', p_type::text, 'document_id', v_doc_id)
  );

  RETURN v_doc_id;
END;
$$;

REVOKE ALL ON FUNCTION public.provider_may_upload_document(public.provider_onboarding_status, public.document_type) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_may_upload_document(public.provider_onboarding_status, public.document_type) TO authenticated;

REVOKE ALL ON FUNCTION public.provider_prepare_document_upload(public.document_type, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_prepare_document_upload(public.document_type, text, bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.provider_finalize_document_upload(text, public.document_type) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_finalize_document_upload(text, public.document_type) TO authenticated;