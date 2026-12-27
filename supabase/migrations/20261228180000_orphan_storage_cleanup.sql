-- One-time orphan storage cleanup (Issue #1030, PR 1): list function, tickets,
-- results, approved snapshot for resumable delete, and the website worker route
-- setting. Files are never removed from SQL.

GRANT USAGE ON SCHEMA storage TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO service_role;

-- ---------------------------------------------------------------------------
-- 1. Orphan list (service_role only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.orphan_account_storage_files()
RETURNS TABLE(bucket_id text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  WITH referenced AS (
    SELECT btrim(p.avatar_url) AS path
      FROM public.profiles p
     WHERE p.avatar_url IS NOT NULL AND btrim(p.avatar_url) <> ''
    UNION
    SELECT btrim(d.storage_path)
      FROM public.provider_documents d
     WHERE d.storage_path IS NOT NULL AND btrim(d.storage_path) <> ''
    UNION
    SELECT btrim(c.file_path)
      FROM public.provider_certificates c
     WHERE c.file_path IS NOT NULL AND btrim(c.file_path) <> ''
    UNION
    SELECT btrim(e.proof_path)
      FROM public.provider_education e
     WHERE e.proof_path IS NOT NULL AND btrim(e.proof_path) <> ''
    UNION
    SELECT btrim(f.evidence_storage_path)
      FROM public.provider_requirement_fulfillments f
     WHERE f.evidence_storage_path IS NOT NULL AND btrim(f.evidence_storage_path) <> ''
    UNION
    SELECT btrim(pay.proof_path)
      FROM public.payments pay
     WHERE pay.proof_path IS NOT NULL AND btrim(pay.proof_path) <> ''
    UNION
    SELECT btrim(s.proof_path)
      FROM public.customer_debt_settlements s
     WHERE s.proof_path IS NOT NULL AND btrim(s.proof_path) <> ''
    UNION
    SELECT btrim(ep.path)
      FROM public.disputes d
     CROSS JOIN LATERAL unnest(COALESCE(d.evidence_paths, '{}')) AS ep(path)
     WHERE ep.path IS NOT NULL AND btrim(ep.path) <> ''
    UNION
    SELECT btrim(ep.path)
      FROM public.no_show_reports r
     CROSS JOIN LATERAL unnest(COALESCE(r.evidence_paths, '{}')) AS ep(path)
     WHERE ep.path IS NOT NULL AND btrim(ep.path) <> ''
  )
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
       o.owner IS NULL
       OR (
         NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = o.owner)
         AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.owner)
       )
     )
     AND NOT EXISTS (
       SELECT 1 FROM referenced r WHERE r.path = o.name
     );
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
GRANT SELECT, INSERT ON public.orphan_storage_cleanup_approved_files TO service_role;

INSERT INTO public.settings (key, value)
VALUES (
  'orphan_storage_cleanup',
  jsonb_build_object('url', 'https://famyeg.com/api/ops/orphan-storage-cleanup')
)
ON CONFLICT (key) DO NOTHING;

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

CREATE OR REPLACE FUNCTION public.lock_orphan_storage_cleanup_approved()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted int;
BEGIN
  IF EXISTS (SELECT 1 FROM public.orphan_storage_cleanup_approved_files) THEN
    RETURN 0;
  END IF;
  INSERT INTO public.orphan_storage_cleanup_approved_files (bucket_id, name)
  SELECT f.bucket_id, f.name
    FROM public.orphan_account_storage_files() f
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;
REVOKE ALL ON FUNCTION public.lock_orphan_storage_cleanup_approved() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_orphan_storage_cleanup_approved() TO service_role;

CREATE OR REPLACE FUNCTION public.orphan_account_storage_delete_targets()
RETURNS TABLE(bucket_id text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT f.bucket_id, f.name
    FROM public.orphan_account_storage_files() f
   WHERE NOT EXISTS (SELECT 1 FROM public.orphan_storage_cleanup_approved_files)
      OR EXISTS (
        SELECT 1
          FROM public.orphan_storage_cleanup_approved_files a
         WHERE a.bucket_id = f.bucket_id AND a.name = f.name
      );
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
    RAISE NOTICE 'famy_invoke_orphan_storage_cleanup skipped: settings.orphan_storage_cleanup.url missing or invalid';
    RETURN;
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