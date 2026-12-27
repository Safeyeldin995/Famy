import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsAnon,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { manifestFromFiles } from "@/lib/ops/orphanStorageCleanup.server";

const GHOST = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0001";
const GHOST2 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0002";
const DELETED_PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OLD_TS = "2026-10-01T00:00:00Z";

let db: PGlite;

async function orphanPaths(): Promise<string[]> {
  const rows = await asServiceRole(db, () =>
    queryRows<{ path: string }>(
      db,
      `SELECT bucket_id || '/' || name AS path FROM public.orphan_account_storage_files()`,
    ),
  );
  return rows.map((r) => r.path).sort();
}

async function storeObject(
  bucket: string,
  name: string,
  opts?: { owner?: string | null; createdAt?: string },
) {
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO storage.objects (bucket_id, name, owner, created_at)
       VALUES ($1, $2, $3, COALESCE($4::timestamptz, now()))`,
      [bucket, name, opts?.owner ?? null, opts?.createdAt ?? OLD_TS],
    ),
  );
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("orphan_account_storage_files rules", () => {
  beforeAll(async () => {
    await asServiceRole(db, async () => {
      await db.exec(`
        DELETE FROM storage.objects WHERE bucket_id IN ('avatars', 'provider-documents');

        INSERT INTO storage.objects (bucket_id, name, owner, created_at) VALUES
          ('avatars', '${GHOST}/orphan.jpg', NULL, timestamptz '${OLD_TS}'),
          ('provider-documents', '${GHOST2}/orphan.pdf', NULL, timestamptz '${OLD_TS}'),
          ('payment-proofs', '${GHOST}/wrong-bucket.jpg', NULL, timestamptz '${OLD_TS}'),
          ('avatars', '${GHOST}/late.jpg', NULL, timestamptz '2026-12-15'),
          ('avatars', '${GHOST}/placeholder.emptyFolderPlaceholder', NULL, timestamptz '${OLD_TS}'),
          ('avatars', '${GHOST}/nested/extra.jpg', NULL, timestamptz '${OLD_TS}'),
          ('avatars', '${IDS.customer}/has-account.jpg', NULL, timestamptz '${OLD_TS}'),
          ('avatars', '${IDS.provider}/provider-folder.jpg', NULL, timestamptz '${OLD_TS}'),
          ('avatars', '${GHOST}/owned-by-live.jpg', '${IDS.customer}', timestamptz '${OLD_TS}'),
          ('avatars', '${GHOST}/in-avatar-url.jpg', NULL, timestamptz '${OLD_TS}'),
          ('provider-documents', '${GHOST}/in-doc-path.pdf', NULL, timestamptz '${OLD_TS}');
      `);

      await db.query(`UPDATE public.profiles SET avatar_url = $1 WHERE id = $2`, [
        `${GHOST}/in-avatar-url.jpg`,
        IDS.customer,
      ]);
      await db.query(
        `INSERT INTO public.provider_documents (provider_id, type, storage_path)
         VALUES ($1, 'id_card_front', $2)`,
        [IDS.provider, `${GHOST}/in-doc-path.pdf`],
      );
      await db.query(
        `INSERT INTO storage.objects (bucket_id, name, created_at)
         VALUES ('avatars', $1, timestamptz '${OLD_TS}')`,
        [`${DELETED_PROFILE}/still-has-profile.jpg`],
      );
    });
    await db.query(`INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT DO NOTHING`, [
      DELETED_PROFILE,
    ]);
    await db.query(
      `INSERT INTO public.profiles (id, full_name, locale) VALUES ($1, 'deleted shell', 'ar')
       ON CONFLICT (id) DO NOTHING`,
      [DELETED_PROFILE],
    );
    const ownerOnly = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await db.query(`INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT DO NOTHING`, [ownerOnly]);
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO storage.objects (bucket_id, name, owner, created_at)
         VALUES ('avatars', $1, $2, timestamptz '${OLD_TS}')`,
        [`${GHOST}/owner-known.jpg`, ownerOnly],
      ),
    );
  });

  it("lists only files that satisfy every rule", async () => {
    expect(await orphanPaths()).toEqual(
      [`avatars/${GHOST}/orphan.jpg`, `provider-documents/${GHOST2}/orphan.pdf`].sort(),
    );
  });

  it("rejects each rule in isolation", async () => {
    const listed = await orphanPaths();
    expect(listed).not.toContain(`payment-proofs/${GHOST}/wrong-bucket.jpg`);
    expect(listed).not.toContain(`avatars/${GHOST}/late.jpg`);
    expect(listed).not.toContain(`avatars/${GHOST}/placeholder.emptyFolderPlaceholder`);
    expect(listed).not.toContain(`avatars/${GHOST}/nested/extra.jpg`);
    expect(listed).not.toContain(`avatars/${IDS.customer}/has-account.jpg`);
    expect(listed).not.toContain(`avatars/${IDS.provider}/provider-folder.jpg`);
    expect(listed).not.toContain(`avatars/${GHOST}/owned-by-live.jpg`);
    expect(listed).not.toContain(`avatars/${GHOST}/in-avatar-url.jpg`);
    expect(listed).not.toContain(`provider-documents/${GHOST}/in-doc-path.pdf`);
    expect(listed).not.toContain(`avatars/${DELETED_PROFILE}/still-has-profile.jpg`);
    expect(listed).not.toContain(`avatars/${GHOST}/owner-known.jpg`);
  });
  it("SQL manifest matches the TypeScript manifest helper", async () => {
    const sql = await asServiceRole(db, () =>
      queryRows<{
        avatars_count: string;
        provider_documents_count: string;
        total_count: string;
        digest: string;
      }>(db, `SELECT * FROM public.orphan_account_storage_manifest()`),
    );
    const files = await asServiceRole(db, () =>
      queryRows<{ bucket_id: string; name: string }>(
        db,
        `SELECT bucket_id, name FROM public.orphan_account_storage_files()`,
      ),
    );
    const ts = manifestFromFiles(files);
    expect(Number(sql[0]!.total_count)).toBe(ts.total_count);
    expect(sql[0]!.digest).toBe(ts.digest);
  });
});

describe("orphan storage cleanup access control", () => {
  it("anon and authenticated cannot claim tickets or read tables", async () => {
    const ticket = await asServiceRole(db, () =>
      queryRows<{ id: string }>(
        db,
        `INSERT INTO public.orphan_storage_cleanup_tickets (mode) VALUES ('check') RETURNING id`,
      ),
    );

    const anonClaim = await tryAsAnon(db, `SELECT public.claim_orphan_storage_cleanup_ticket($1)`, [
      ticket[0]!.id,
    ]);
    expect(anonClaim.ok).toBe(false);

    const userClaim = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.claim_orphan_storage_cleanup_ticket($1)`,
      [ticket[0]!.id],
    );
    expect(userClaim.ok).toBe(false);

    const anonRead = await tryAsAnon(
      db,
      `SELECT count(*)::int AS n FROM public.orphan_storage_cleanup_tickets`,
    );
    expect(anonRead.ok).toBe(false);
  });

  it("famy_invoke_orphan_storage_cleanup posts only with pg_net", async () => {
    await db.exec("DELETE FROM net._http_journal");
    await asServiceRole(db, () =>
      db.query(`SELECT public.famy_invoke_orphan_storage_cleanup('check')`),
    );
    const calls = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM net._http_journal
        WHERE url LIKE '%/api/ops/orphan-storage-cleanup'`,
    );
    expect(calls[0]?.n).toBe("1");
  });
});
