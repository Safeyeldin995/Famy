import type { PGlite } from "@electric-sql/pglite";
import { asServiceRole, queryRows } from "./booking-lifecycle.harness";

export async function grantOrphanStorageTestAccess(db: PGlite): Promise<void> {
  await db.exec(`
    GRANT USAGE ON SCHEMA storage TO service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO service_role;
  `);
}

/** Replaces Production hard-coded stop rule with expectations from settings (tests only). */
export async function installTestOrphanManifestGuard(db: PGlite): Promise<void> {
  await db.exec(`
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
         WHERE s.key = 'orphan_storage_cleanup_test';

        IF v_settings IS NULL THEN
          RAISE EXCEPTION 'orphan_storage_cleanup_test_settings_missing';
        END IF;

        v_expected_avatars := (v_settings ->> 'expected_avatars')::int;
        v_expected_provider_documents := (v_settings ->> 'expected_provider_documents')::int;
        v_expected_total := (v_settings ->> 'expected_total')::int;
        v_expected_md5 := NULLIF(btrim(v_settings ->> 'expected_md5'), '');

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
    `);
}

export async function syncOrphanCleanupTestExpectationsFromLiveManifest(db: PGlite): Promise<void> {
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
      `INSERT INTO public.settings (key, value)
       VALUES (
         'orphan_storage_cleanup_test',
         jsonb_build_object(
           'expected_avatars', $1::int,
           'expected_provider_documents', $2::int,
           'expected_total', $3::int,
           'expected_md5', $4::text
         )
       )
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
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