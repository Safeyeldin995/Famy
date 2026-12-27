-- Issue #1030 PR 1: one-time Production check run via pg_net (no cron).
-- Safe no-op when pg_net is absent or the worker URL is not configured.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM public.famy_invoke_orphan_storage_cleanup('check');
  ELSE
    RAISE NOTICE 'orphan storage cleanup check skipped: pg_net is required';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'orphan storage cleanup check skipped (%)', SQLERRM;
END $$;