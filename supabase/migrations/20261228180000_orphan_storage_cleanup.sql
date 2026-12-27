-- One-time orphan storage cleanup (Issue #1030, PR 1): list function, tickets,
-- results, approved snapshot for resumable delete, and the website worker route
-- setting. Files are never removed from SQL.

-- ---------------------------------------------------------------------------
-- 1. Orphan list (service_role only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.orphan_account_storage_file_referenced(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE strpos(COALESCE(p.avatar_url, ''), p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.provider_documents d
     WHERE strpos(COALESCE(d.storage_path, ''), p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.provider_certificates c
     WHERE strpos(COALESCE(c.file_path, ''), p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.provider_education e
     WHERE strpos(COALESCE(e.proof_path, ''), p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.provider_requirement_fulfillments f
     WHERE strpos(COALESCE(f.evidence_storage_path, ''), p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.payments pay
     WHERE strpos(COALESCE(pay.proof_path, ''), p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.customer_debt_settlements s
     WHERE strpos(COALESCE(s.proof_path, ''), p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.disputes d
     CROSS JOIN LATERAL unnest(COALESCE(d.evidence_paths, '{}')) AS ep(path)
     WHERE strpos(ep.path, p_name) > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.no_show_reports r
     CROSS JOIN LATERAL unnest(COALESCE(r.evidence_paths, '{}')) AS ep(path)
     WHERE strpos(ep.path, p_name) > 0
  );
$$;

REVOKE ALL ON FUNCTION public.orphan_account_storage_file_referenced(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_account_storage_file_referenced(text) TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_account_storage_files()
RETURNS TABLE(bucket_id text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT o.bucket_id::text, o.name::text
    FROM storage.objects o
   WHERE o.bucket_id IN ('avatars', 'provider-documents')
     AND o.created_at < timestamptz '2026-12-01'
     AND o.name NOT LIKE '%.emptyFolderPlaceholder'
     AND o.name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}/[^/]+$'
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
        WHERE p.id = split_part(o.name, '/', 1)::uuid
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.providers pr
        WHERE pr.id = split_part(o.name, '/', 1)::uuid
     )
     AND NOT EXISTS (
       SELECT 1 FROM auth.users u
        WHERE u.id = split_part(o.name, '/', 1)::uuid
     )
     AND (
       o.owner_id IS NULL
       OR (
         NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id::text = o.owner_id)
         AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id::text = o.owner_id)
       )
     )
     AND NOT public.orphan_account_storage_file_referenced(o.name);
$$;

REVOKE ALL ON FUNCTION public.orphan_account_storage_files() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_account_storage_files() TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_account_storage_manifest()
RETURNS TABLE(
  avatars_count bigint,
  provider_documents_count bigint,
  total_count bigint,
  digest text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT
    count(*) FILTER (WHERE f.bucket_id = 'avatars')::bigint,
    count(*) FILTER (WHERE f.bucket_id = 'provider-documents')::bigint,
    count(*)::bigint,
    coalesce(
      md5(
        string_agg(
          f.bucket_id || '/' || f.name,
          E'\n' ORDER BY (f.bucket_id || '/' || f.name) COLLATE "C"
        )
      ),
      md5('')
    )
  FROM public.orphan_account_storage_files() f;
$$;

REVOKE ALL ON FUNCTION public.orphan_account_storage_manifest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_account_storage_manifest() TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Tickets, results, approved snapshot
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.orphan_storage_cleanup_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL CHECK (mode IN ('check', 'delete')),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz NULL
);
ALTER TABLE public.orphan_storage_cleanup_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orphan_storage_cleanup_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orphan_storage_cleanup_tickets TO service_role;

CREATE TABLE IF NOT EXISTS public.orphan_storage_cleanup_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL,
  ran_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL,
  avatars_count int NOT NULL,
  provider_documents_count int NOT NULL,
  total_count int NOT NULL,
  removed_count int NOT NULL DEFAULT 0
);
ALTER TABLE public.orphan_storage_cleanup_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orphan_storage_cleanup_results FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.orphan_storage_cleanup_results TO service_role;

CREATE TABLE IF NOT EXISTS public.orphan_storage_cleanup_approved_files (
  bucket_id text NOT NULL,
  name text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_id, name)
);
ALTER TABLE public.orphan_storage_cleanup_approved_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orphan_storage_cleanup_approved_files FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.orphan_storage_cleanup_approved_files TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_storage_cleanup_approved_manifest()
RETURNS TABLE(
  avatars_count bigint,
  provider_documents_count bigint,
  total_count bigint,
  digest text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    count(*) FILTER (WHERE a.bucket_id = 'avatars')::bigint,
    count(*) FILTER (WHERE a.bucket_id = 'provider-documents')::bigint,
    count(*)::bigint,
    coalesce(
      md5(
        string_agg(
          a.bucket_id || '/' || a.name,
          E'\n' ORDER BY (a.bucket_id || '/' || a.name) COLLATE "C"
        )
      ),
      md5('')
    )
  FROM public.orphan_storage_cleanup_approved_files a;
$$;

REVOKE ALL ON FUNCTION public.orphan_storage_cleanup_approved_manifest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_storage_cleanup_approved_manifest() TO service_role;

INSERT INTO public.settings (key, value)
VALUES (
  'orphan_storage_cleanup',
  jsonb_build_object(
    'url', 'https://famyeg.com/api/ops/orphan-storage-cleanup',
    'expected_avatars', 60,
    'expected_provider_documents', 52,
    'expected_total', 112,
    'expected_md5', '0ac4d646bed9c3489f5812b67f778fe5'
  )
)
ON CONFLICT (key) DO NOTHING;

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
DECLARE
  v_settings jsonb;
  v_expected_avatars int;
  v_expected_provider_documents int;
  v_expected_total int;
  v_expected_md5 text;
BEGIN
  SELECT s.value INTO v_settings
    FROM public.settings s
   WHERE s.key = 'orphan_storage_cleanup';

  v_expected_avatars := (v_settings ->> 'expected_avatars')::int;
  v_expected_provider_documents := (v_settings ->> 'expected_provider_documents')::int;
  v_expected_total := (v_settings ->> 'expected_total')::int;
  v_expected_md5 := NULLIF(btrim(v_settings ->> 'expected_md5'), '');

  IF v_expected_total IS NULL OR v_expected_md5 IS NULL THEN
    RAISE EXCEPTION 'orphan_storage_cleanup_settings_incomplete';
  END IF;

  IF p_total_count IS DISTINCT FROM v_expected_total
     OR p_avatars_count IS DISTINCT FROM v_expected_avatars
     OR p_provider_documents_count IS DISTINCT FROM v_expected_provider_documents
  THEN
    RAISE EXCEPTION 'orphan_storage_cleanup_count_mismatch';
  END IF;

  IF p_digest IS DISTINCT FROM v_expected_md5 THEN
    RAISE EXCEPTION 'orphan_storage_cleanup_digest_mismatch';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.orphan_storage_cleanup_require_manifest(bigint, bigint, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_storage_cleanup_require_manifest(bigint, bigint, bigint, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_storage_cleanup_check_live_manifest()
RETURNS TABLE(
  avatars_count bigint,
  provider_documents_count bigint,
  total_count bigint,
  digest text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_row record;
BEGIN
  SELECT * INTO v_row FROM public.orphan_account_storage_manifest();
  PERFORM public.orphan_storage_cleanup_require_manifest(
    v_row.avatars_count,
    v_row.provider_documents_count,
    v_row.total_count,
    v_row.digest
  );
  RETURN QUERY SELECT
    v_row.avatars_count,
    v_row.provider_documents_count,
    v_row.total_count,
    v_row.digest;
END;
$$;
REVOKE ALL ON FUNCTION public.orphan_storage_cleanup_check_live_manifest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_storage_cleanup_check_live_manifest() TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_storage_cleanup_ensure_approved()
RETURNS TABLE(
  avatars_count bigint,
  provider_documents_count bigint,
  total_count bigint,
  digest text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_row record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.orphan_storage_cleanup_approved_files) THEN
    SELECT * INTO v_row FROM public.orphan_account_storage_manifest();
    PERFORM public.orphan_storage_cleanup_require_manifest(
      v_row.avatars_count,
      v_row.provider_documents_count,
      v_row.total_count,
      v_row.digest
    );
    INSERT INTO public.orphan_storage_cleanup_approved_files (bucket_id, name)
    SELECT f.bucket_id, f.name
      FROM public.orphan_account_storage_files() f;
  END IF;

  SELECT * INTO v_row FROM public.orphan_storage_cleanup_approved_manifest();
  PERFORM public.orphan_storage_cleanup_require_manifest(
    v_row.avatars_count,
    v_row.provider_documents_count,
    v_row.total_count,
    v_row.digest
  );

  RETURN QUERY SELECT
    v_row.avatars_count,
    v_row.provider_documents_count,
    v_row.total_count,
    v_row.digest;
END;
$$;
REVOKE ALL ON FUNCTION public.orphan_storage_cleanup_ensure_approved() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_storage_cleanup_ensure_approved() TO service_role;

CREATE OR REPLACE FUNCTION public.claim_orphan_storage_cleanup_ticket(p_ticket uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode text;
BEGIN
  IF p_ticket IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE public.orphan_storage_cleanup_tickets
     SET used_at = now()
   WHERE id = p_ticket
     AND used_at IS NULL
     AND created_at >= now() - interval '2 minutes'
  RETURNING mode INTO v_mode;
  RETURN v_mode;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_orphan_storage_cleanup_ticket(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_orphan_storage_cleanup_ticket(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.record_orphan_storage_cleanup_result(
  p_mode text,
  p_status text,
  p_avatars_count int,
  p_provider_documents_count int,
  p_total_count int,
  p_removed_count int
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.orphan_storage_cleanup_results (
    mode, status, avatars_count, provider_documents_count, total_count, removed_count
  )
  VALUES (
    p_mode, p_status, p_avatars_count, p_provider_documents_count, p_total_count, p_removed_count
  );
END;
$$;
REVOKE ALL ON FUNCTION public.record_orphan_storage_cleanup_result(text, text, int, int, int, int)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_orphan_storage_cleanup_result(text, text, int, int, int, int)
  TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_account_storage_delete_targets()
RETURNS TABLE(bucket_id text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT a.bucket_id, a.name
    FROM public.orphan_storage_cleanup_approved_files a
   INNER JOIN public.orphan_account_storage_files() f
      ON f.bucket_id = a.bucket_id AND f.name = a.name
   WHERE EXISTS (SELECT 1 FROM public.orphan_storage_cleanup_approved_files);
$$;

REVOKE ALL ON FUNCTION public.orphan_account_storage_delete_targets() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orphan_account_storage_delete_targets() TO service_role;

-- ---------------------------------------------------------------------------
-- 3. pg_net invoke helper (check or delete ticket)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.famy_invoke_orphan_storage_cleanup(p_mode text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_ticket uuid;
BEGIN
  IF p_mode IS NULL OR p_mode NOT IN ('check', 'delete') THEN
    RAISE EXCEPTION 'invalid orphan storage cleanup mode';
  END IF;

  DELETE FROM public.orphan_storage_cleanup_tickets
   WHERE created_at < now() - interval '1 day';

  SELECT NULLIF(btrim(s.value->>'url'), '') INTO v_url
    FROM public.settings s
   WHERE s.key = 'orphan_storage_cleanup';

  IF v_url IS NULL OR v_url !~ '^https://[^/?#]+/api/ops/orphan-storage-cleanup$' THEN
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