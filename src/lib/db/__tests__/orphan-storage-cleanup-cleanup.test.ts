import { describe, expect, it } from "vitest";
import { createMigrationReplayDb, replayAllMigrations } from "./migration-replay.harness";

const ORPHAN_STORAGE_FUNCTIONS = [
  "public.orphan_account_storage_file_referenced(text)",
  "public.orphan_account_storage_files()",
  "public.orphan_account_storage_manifest()",
  "public.orphan_storage_cleanup_approved_manifest()",
  "public.orphan_storage_cleanup_require_manifest(bigint,bigint,bigint,text)",
  "public.orphan_storage_cleanup_check_live_manifest()",
  "public.orphan_storage_cleanup_ensure_approved()",
  "public.claim_orphan_storage_cleanup_ticket(uuid)",
  "public.record_orphan_storage_cleanup_result(text,text,integer,integer,integer,integer)",
  "public.orphan_account_storage_delete_targets()",
  "public.famy_invoke_orphan_storage_cleanup(text)",
  "public.orphan_storage_cleanup_approved_still_in_storage_count()",
] as const;

const ORPHAN_STORAGE_TABLES = [
  "orphan_storage_cleanup_tickets",
  "orphan_storage_cleanup_results",
  "orphan_storage_cleanup_approved_files",
] as const;

describe("orphan storage cleanup teardown migration", () => {
  it("leaves no orphan-storage cleanup functions, tables, or settings row", async () => {
    const db = await createMigrationReplayDb();
    await replayAllMigrations(db);

    for (const sig of ORPHAN_STORAGE_FUNCTIONS) {
      const { rows } = await db.query<{ exists: boolean }>(
        `SELECT to_regprocedure($1::text) IS NOT NULL AS exists`,
        [sig],
      );
      expect(rows[0]?.exists, sig).toBe(false);
    }

    for (const table of ORPHAN_STORAGE_TABLES) {
      const { rows } = await db.query<{ exists: boolean }>(
        `SELECT to_regclass('public.' || $1) IS NOT NULL AS exists`,
        [table],
      );
      expect(rows[0]?.exists, table).toBe(false);
    }

    const { rows: settings } = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM public.settings WHERE key = 'orphan_storage_cleanup'`,
    );
    expect(settings[0]?.n).toBe("0");
  }, 300_000);
});