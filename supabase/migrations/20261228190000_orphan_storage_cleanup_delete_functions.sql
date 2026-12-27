-- Issue #1030 PR 2: hard-code Production stop rule and worker URL (settings are admin-editable).

DELETE FROM public.settings WHERE key = 'orphan_storage_cleanup';

CREATE OR REPLACE FUNCTION public.orphan_storage_cleanup_require_manifest(
  p_avatars_count bigint,
  p_provider_documents_count bigint,
  p_total_count bigint,
  p_digest text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_total_count IS DISTINCT FROM 112
     OR p_avatars_count IS DISTINCT FROM 60
     OR p_provider_documents_count IS DISTINCT FROM 52
  THEN
    RAISE EXCEPTION 'orphan_storage_cleanup_count_mismatch';
  END IF;

  IF p_digest IS DISTINCT FROM '0ac4d646bed9c3489f5812b67f778fe5' THEN
    RAISE EXCEPTION 'orphan_storage_cleanup_digest_mismatch';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.orphan_storage_cleanup_require_manifest(bigint, bigint, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_storage_cleanup_require_manifest(bigint, bigint, bigint, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.famy_invoke_orphan_storage_cleanup(p_mode text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text := 'https://famyeg.com/api/ops/orphan-storage-cleanup';
  v_ticket uuid;
BEGIN
  IF p_mode IS NULL OR p_mode NOT IN ('check', 'delete') THEN
    RAISE EXCEPTION 'invalid orphan storage cleanup mode';
  END IF;

  DELETE FROM public.orphan_storage_cleanup_tickets
   WHERE created_at < now() - interval '1 day';

  IF v_url !~ '^https://[^/?#]+/api/ops/orphan-storage-cleanup$' THEN
    RAISE EXCEPTION 'orphan_storage_cleanup_worker_url_invalid';
  END IF;

  INSERT INTO public.orphan_storage_cleanup_tickets (mode)
  VALUES (p_mode)
  RETURNING id INTO v_ticket;

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('ticket', v_ticket),
    timeout_milliseconds := 55000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.famy_invoke_orphan_storage_cleanup(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_invoke_orphan_storage_cleanup(text) TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_storage_cleanup_approved_still_in_storage_count()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT count(*)::bigint
    FROM public.orphan_storage_cleanup_approved_files a
   INNER JOIN storage.objects o
      ON o.bucket_id = a.bucket_id AND o.name = a.name;
$$;
REVOKE ALL ON FUNCTION public.orphan_storage_cleanup_approved_still_in_storage_count()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_storage_cleanup_approved_still_in_storage_count()
  TO service_role;