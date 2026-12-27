-- Issue #1030 PR 2: one-time Production delete run via pg_net (no cron).
-- Applied alone after 20261228190000 and deploy. Product Owner approval required before merge.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'orphan storage cleanup delete skipped: pg_net unavailable';
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.orphan_account_storage_files()) THEN
    RAISE NOTICE 'orphan storage cleanup delete skipped: no matching files';
    RETURN;
  END IF;

  PERFORM public.famy_invoke_orphan_storage_cleanup('delete');
END $$;