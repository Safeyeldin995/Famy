-- Issue #1030 PR 1: one-time Production check run via pg_net (no cron).
-- Skips when pg_net is absent or when no file matches the orphan rules.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'orphan storage cleanup check skipped: pg_net unavailable';
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.orphan_account_storage_files()) THEN
    RAISE NOTICE 'orphan storage cleanup check skipped: no matching files';
    RETURN;
  END IF;

  PERFORM public.famy_invoke_orphan_storage_cleanup('check');
END $$;