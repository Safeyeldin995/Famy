-- Issue #1030 PR 3: remove one-time orphan storage cleanup machinery after verified delete.
-- Re-runnable: every step is IF EXISTS; no CASCADE (path lists must not leak via dependents).

DROP FUNCTION IF EXISTS public.famy_invoke_orphan_storage_cleanup(text);
DROP FUNCTION IF EXISTS public.orphan_storage_cleanup_approved_still_in_storage_count();
DROP FUNCTION IF EXISTS public.orphan_account_storage_delete_targets();
DROP FUNCTION IF EXISTS public.record_orphan_storage_cleanup_result(text, text, int, int, int, int);
DROP FUNCTION IF EXISTS public.claim_orphan_storage_cleanup_ticket(uuid);
DROP FUNCTION IF EXISTS public.orphan_storage_cleanup_ensure_approved();
DROP FUNCTION IF EXISTS public.orphan_storage_cleanup_check_live_manifest();
DROP FUNCTION IF EXISTS public.orphan_storage_cleanup_require_manifest(bigint, bigint, bigint, text);
DROP FUNCTION IF EXISTS public.orphan_storage_cleanup_approved_manifest();
DROP FUNCTION IF EXISTS public.orphan_account_storage_manifest();
DROP FUNCTION IF EXISTS public.orphan_account_storage_files();
DROP FUNCTION IF EXISTS public.orphan_account_storage_file_referenced(text);

DROP TABLE IF EXISTS public.orphan_storage_cleanup_approved_files;
DROP TABLE IF EXISTS public.orphan_storage_cleanup_results;
DROP TABLE IF EXISTS public.orphan_storage_cleanup_tickets;

DELETE FROM public.settings WHERE key = 'orphan_storage_cleanup';