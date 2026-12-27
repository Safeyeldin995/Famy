import type { PGlite } from "@electric-sql/pglite";
import { asServiceRole, queryRows } from "./booking-lifecycle.harness";

export async function grantOrphanStorageTestAccess(db: PGlite): Promise<void> {
  await db.exec(`
    GRANT USAGE ON SCHEMA storage TO service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO service_role;
  `);
}

export async function syncOrphanCleanupSettingsFromLiveManifest(db: PGlite): Promise<void> {
  const [row] = await asServiceRole(db, () =>
    queryRows<{
      avatars_count: string;
      provider_documents_count: string;
      total_count: string;
      digest: string;
    }>(db, `SELECT * FROM public.orphan_account_storage_manifest()`),
  );
  if (!row) throw new Error("expected orphan manifest row");
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.settings
          SET value = value
            || jsonb_build_object(
              'expected_avatars', $1::int,
              'expected_provider_documents', $2::int,
              'expected_total', $3::int,
              'expected_md5', $4::text
            )
        WHERE key = 'orphan_storage_cleanup'`,
      [
        Number(row.avatars_count),
        Number(row.provider_documents_count),
        Number(row.total_count),
        row.digest,
      ],
    ),
  );
}

export async function clearOrphanCleanupApproved(db: PGlite): Promise<void> {
  await asServiceRole(db, () =>
    db.query(`DELETE FROM public.orphan_storage_cleanup_approved_files`),
  );
}
