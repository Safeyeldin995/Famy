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
import {
  clearOrphanCleanupApproved,
  grantOrphanStorageTestAccess,
  installTestOrphanManifestGuard,
  syncOrphanCleanupTestExpectationsFromLiveManifest,
} from "./orphan-storage-cleanup.harness";

const GHOST = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0001";
const GHOST2 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0002";
const DELETED_PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const AUTH_ONLY_OWNER = "cccccccc-cccc-4ccc-8ccc-cccccccc0001";
const PROFILE_ONLY_OWNER = "dddddddd-dddd-4ddd-8ddd-dddddddddd01";
const OLD_TS = "2026-10-01T00:00:00Z";

const SERVICE_FUNCTIONS = [
  "orphan_account_storage_files()",
  "orphan_account_storage_manifest()",
  "orphan_storage_cleanup_approved_manifest()",
  "orphan_storage_cleanup_check_live_manifest()",
  "orphan_storage_cleanup_ensure_approved()",
  "orphan_account_storage_delete_targets()",
  "orphan_storage_cleanup_approved_still_in_storage_count()",
  "claim_orphan_storage_cleanup_ticket('00000000-0000-0000-0000-000000000001'::uuid)",
  "record_orphan_storage_cleanup_result('check', 'check_ok', 0, 0, 0, 0)",
  "orphan_account_storage_file_referenced('x')",
  "orphan_storage_cleanup_require_manifest(0, 0, 0, md5(''))",
  "famy_invoke_orphan_storage_cleanup('check')",
] as const;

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

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
  await grantOrphanStorageTestAccess(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("orphan storage cleanup production stop rule", () => {
  it("hard-codes Production counts and digest in require_manifest", async () => {
    const [row] = await asServiceRole(db, () =>
      queryRows<{ def: string }>(
        db,
        `SELECT pg_get_functiondef(
           'public.orphan_storage_cleanup_require_manifest(bigint,bigint,bigint,text)'::regprocedure
         ) AS def`,
      ),
    );
    const def = row!.def;
    expect(def).toContain("112");
    expect(def).toContain("60");
    expect(def).toContain("52");
    expect(def).toContain("0ac4d646bed9c3489f5812b67f778fe5");
    expect(def).not.toContain("FROM public.settings");
  });

  it("does not read settings for manifest checks", async () => {
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.settings (key, value) VALUES (
           'orphan_storage_cleanup',
           '{"expected_total": 1, "expected_avatars": 1, "expected_provider_documents": 0, "expected_md5": "00000000000000000000000000000000"}'::jsonb
         )
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      ),
    );
    let err = "";
    await asServiceRole(db, async () => {
      try {
        await db.query(
          `SELECT public.orphan_storage_cleanup_require_manifest(2::bigint, 1::bigint, 3::bigint, 'deadbeef')`,
        );
      } catch (error) {
        err = error instanceof Error ? error.message : String(error);
      }
    });
    expect(err).toContain("orphan_storage_cleanup_count_mismatch");
    await asServiceRole(db, () =>
      db.query(`DELETE FROM public.settings WHERE key = 'orphan_storage_cleanup'`),
    );
  });
});

describe("orphan_account_storage_files rules", () => {
  beforeAll(async () => {
    await asServiceRole(db, async () => {
      await db.exec(`
        DELETE FROM storage.objects WHERE bucket_id IN ('avatars', 'provider-documents');

        INSERT INTO storage.objects (bucket_id, name, owner_id, created_at) VALUES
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
    await db.query(`INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT DO NOTHING`, [
      AUTH_ONLY_OWNER,
    ]);
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO storage.objects (bucket_id, name, owner_id, created_at)
         VALUES ('avatars', $1, $2, timestamptz '${OLD_TS}')`,
        [`${GHOST}/owner-auth-only.jpg`, AUTH_ONLY_OWNER],
      ),
    );
    await db.query(`INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT DO NOTHING`, [
      PROFILE_ONLY_OWNER,
    ]);
    await db.query(
      `INSERT INTO public.profiles (id, full_name, locale) VALUES ($1, 'owner profile', 'ar')
       ON CONFLICT (id) DO NOTHING`,
      [PROFILE_ONLY_OWNER],
    );
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO storage.objects (bucket_id, name, owner_id, created_at)
         VALUES ('avatars', $1, $2, timestamptz '${OLD_TS}')`,
        [`${GHOST}/owner-profile-only.jpg`, PROFILE_ONLY_OWNER],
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
    expect(listed).not.toContain(`avatars/${GHOST}/owner-auth-only.jpg`);
    expect(listed).not.toContain(`avatars/${GHOST}/owner-profile-only.jpg`);
  });
});

describe("orphan path references in product columns", () => {
  const AVATAR_PATH = `${GHOST}/ref-col.jpg`;

  async function seedOrphan(bucket: string, name: string) {
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO storage.objects (bucket_id, name, created_at)
         VALUES ($1, $2, timestamptz '${OLD_TS}')
         ON CONFLICT DO NOTHING`,
        [bucket, name],
      ),
    );
  }

  const expectExcluded = async (bucket: string, name: string) => {
    expect(await orphanPaths()).not.toContain(`${bucket}/${name}`);
  };

  it("profiles.avatar_url bare path", async () => {
    await seedOrphan("avatars", AVATAR_PATH);
    await db.query(`UPDATE public.profiles SET avatar_url = $1 WHERE id = $2`, [
      AVATAR_PATH,
      IDS.customer,
    ]);
    await expectExcluded("avatars", AVATAR_PATH);
    await db.query(`UPDATE public.profiles SET avatar_url = NULL WHERE id = $1`, [IDS.customer]);
  });

  it("profiles.avatar_url full URL", async () => {
    await seedOrphan("avatars", AVATAR_PATH);
    await db.query(`UPDATE public.profiles SET avatar_url = $1 WHERE id = $2`, [
      `https://cdn.example.com/storage/v1/object/public/avatars/${AVATAR_PATH}`,
      IDS.customer,
    ]);
    await expectExcluded("avatars", AVATAR_PATH);
    await db.query(`UPDATE public.profiles SET avatar_url = NULL WHERE id = $1`, [IDS.customer]);
  });

  it("provider_documents.storage_path", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    const id = "00000000-0000-0000-0000-0000000d0001";
    await db.query(
      `INSERT INTO public.provider_documents (id, provider_id, type, storage_path)
       VALUES ($1, $2, 'id_card_front', $3)`,
      [id, IDS.provider, AVATAR_PATH],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(`DELETE FROM public.provider_documents WHERE id = $1`, [id]);
  });

  it("provider_certificates.file_path", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    const id = "00000000-0000-0000-0000-0000000d0002";
    const wrapped = `${IDS.provider}/wrap-${AVATAR_PATH}`;
    await db.query(
      `INSERT INTO public.provider_certificates (id, provider_id, title, issuer, file_path, status)
       VALUES ($1, $2, 'Certificate title', 'Valid Issuer Name', $3, 'pending')`,
      [id, IDS.provider, wrapped],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(`DELETE FROM public.provider_certificates WHERE id = $1`, [id]);
  });

  it("provider_education.proof_path", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    const wrapped = `${IDS.provider}/wrap-${AVATAR_PATH}`;
    await db.query(
      `INSERT INTO public.provider_education (provider_id, institution, degree, proof_path)
       VALUES ($1, 'Valid School Name', 'Valid degree title', $2)`,
      [IDS.provider, wrapped],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(`DELETE FROM public.provider_education WHERE provider_id = $1`, [IDS.provider]);
  });

  it("provider_requirement_fulfillments.evidence_storage_path", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    const req = "00000000-0000-0000-0000-0000000d0003";
    const service = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.services WHERE slug = 'hourly-babysitting' LIMIT 1`,
    );
    await db.query(
      `INSERT INTO public.service_requirements (id, service_id, code, name_en, name_ar, requirement_type, fulfillment_mode)
       VALUES ($1, $2, 'evidence_ref', 'E', 'E', 'certification', 'provider')`,
      [req, service[0]!.id],
    );
    await db.query(
      `INSERT INTO public.provider_requirement_fulfillments (provider_id, requirement_id, status, evidence_storage_path)
       VALUES ($1, $2, 'pending', $3)`,
      [IDS.provider, req, AVATAR_PATH],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(
      `DELETE FROM public.provider_requirement_fulfillments WHERE requirement_id = $1`,
      [req],
    );
    await db.query(`DELETE FROM public.service_requirements WHERE id = $1`, [req]);
  });

  it("payments.proof_path", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    const booking = await queryRows<{ id: string; price_total: string }>(
      db,
      `SELECT id, price_total::text FROM public.bookings WHERE customer_id = $1 LIMIT 1`,
      [IDS.customer],
    );
    const method = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.payment_methods WHERE code = 'instapay' LIMIT 1`,
    );
    await db.query(
      `INSERT INTO public.payments (
         booking_id, customer_id, amount, currency, proof_path, status,
         payment_method_id, payment_method_code, payment_method_type, method
       ) VALUES ($1, $2, $3::numeric, 'EGP', $4, 'pending', $5, 'instapay', 'manual_transfer', 'instapay')`,
      [
        booking[0]!.id,
        IDS.customer,
        booking[0]!.price_total,
        `https://proofs.example/${AVATAR_PATH}`,
        method[0]!.id,
      ],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(`DELETE FROM public.payments WHERE proof_path = $1`, [AVATAR_PATH]);
  });

  it("customer_debt_settlements.proof_path", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    await db.query(
      `INSERT INTO public.customer_debt_settlements (customer_id, amount, currency, method, status, debt_ids, proof_path)
       VALUES ($1, 5, 'EGP', 'instapay', 'pending', '{}'::uuid[], $2)`,
      [IDS.customer, AVATAR_PATH],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(`DELETE FROM public.customer_debt_settlements WHERE proof_path = $1`, [
      AVATAR_PATH,
    ]);
  });

  it("disputes.evidence_paths", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    const booking = await queryRows<{ id: string; status: string }>(
      db,
      `SELECT id, status::text AS status FROM public.bookings WHERE customer_id = $1 LIMIT 1`,
      [IDS.customer],
    );
    await db.query(
      `INSERT INTO public.disputes (booking_id, opened_by, opened_by_role, previous_status, reason, description, evidence_paths, status)
       VALUES ($1, $2, 'customer', $3::public.booking_status, 'test', 'detail', ARRAY[$4]::text[], 'open')`,
      [booking[0]!.id, IDS.customer, booking[0]!.status, AVATAR_PATH],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(`DELETE FROM public.disputes WHERE booking_id = $1`, [booking[0]!.id]);
  });

  it("no_show_reports.evidence_paths", async () => {
    await seedOrphan("provider-documents", AVATAR_PATH);
    const booking = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.bookings WHERE customer_id = $1 LIMIT 1`,
      [IDS.customer],
    );
    await db.query(
      `INSERT INTO public.no_show_reports (booking_id, reported_by, reporter_role, reported_party, previous_status, reason, evidence_paths, status)
       VALUES ($1, $2, 'customer', 'provider', 'confirmed', 'test', ARRAY[$3]::text[], 'open')`,
      [booking[0]!.id, IDS.customer, AVATAR_PATH],
    );
    await expectExcluded("provider-documents", AVATAR_PATH);
    await db.query(`DELETE FROM public.no_show_reports WHERE booking_id = $1`, [booking[0]!.id]);
  });
});

describe("orphan storage cleanup manifest and approval", () => {
  beforeAll(async () => {
    await installTestOrphanManifestGuard(db);
  });

  it("uses COLLATE C for digest on mixed-case names", async () => {
    await asServiceRole(db, async () => {
      await db.query(
        `DELETE FROM storage.objects WHERE bucket_id IN ('avatars', 'provider-documents')`,
      );
      await db.query(
        `INSERT INTO storage.objects (bucket_id, name, created_at) VALUES
          ('avatars', $1, timestamptz '${OLD_TS}'),
          ('provider-documents', $2, timestamptz '${OLD_TS}')`,
        [`${GHOST}/ZZZ-UpPer.JPG`, `${GHOST2}/path-with_underscores.PDF`],
      );
    });
    const [row] = await asServiceRole(db, () =>
      queryRows<{ digest: string }>(
        db,
        `SELECT digest FROM public.orphan_account_storage_manifest()`,
      ),
    );
    const lines = [
      `avatars/${GHOST}/ZZZ-UpPer.JPG`,
      `provider-documents/${GHOST2}/path-with_underscores.PDF`,
    ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const { createHash } = await import("node:crypto");
    const nodeDigest = createHash("md5").update(lines.join("\n"), "utf8").digest("hex");
    expect(row!.digest).toBe(nodeDigest);
  });

  it("wrong md5 never stores approved files", async () => {
    await clearOrphanCleanupApproved(db);
    await syncOrphanCleanupTestExpectationsFromLiveManifest(db);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.settings SET value = jsonb_set(value, '{expected_md5}', '"00000000000000000000000000000000"')
          WHERE key = 'orphan_storage_cleanup_test'`,
      ),
    );
    let digestError = "";
    await asServiceRole(db, async () => {
      try {
        await db.query(`SELECT public.orphan_storage_cleanup_ensure_approved()`);
      } catch (error) {
        digestError = error instanceof Error ? error.message : String(error);
      }
    });
    expect(digestError).toContain("orphan_storage_cleanup_digest_mismatch");
    const n = await asServiceRole(db, () =>
      queryRows<{ n: string }>(
        db,
        `SELECT count(*)::text AS n FROM public.orphan_storage_cleanup_approved_files`,
      ),
    );
    expect(n[0]?.n).toBe("0");
  });

  it("delete targets are empty until approved", async () => {
    await clearOrphanCleanupApproved(db);
    const n = await asServiceRole(db, () =>
      queryRows<{ n: string }>(
        db,
        `SELECT count(*)::text AS n FROM public.orphan_account_storage_delete_targets()`,
      ),
    );
    expect(n[0]?.n).toBe("0");
  });
});

describe("orphan storage cleanup access control", () => {
  it("anon and authenticated cannot use service functions or read tables", async () => {
    for (const fn of SERVICE_FUNCTIONS) {
      const anon = await tryAsAnon(db, `SELECT public.${fn}`);
      expect(anon.ok).toBe(false);
      const user = await tryAsUser(db, IDS.customer, `SELECT public.${fn}`);
      expect(user.ok).toBe(false);
    }
    for (const table of [
      "orphan_storage_cleanup_tickets",
      "orphan_storage_cleanup_results",
      "orphan_storage_cleanup_approved_files",
    ]) {
      const anon = await tryAsAnon(db, `SELECT count(*) FROM public.${table}`);
      expect(anon.ok).toBe(false);
      const user = await tryAsUser(db, IDS.customer, `SELECT count(*) FROM public.${table}`);
      expect(user.ok).toBe(false);
    }
  });

  it("famy_invoke uses a hard-coded Production worker URL", async () => {
    const [row] = await asServiceRole(db, () =>
      queryRows<{ def: string }>(
        db,
        `SELECT pg_get_functiondef('public.famy_invoke_orphan_storage_cleanup(text)'::regprocedure) AS def`,
      ),
    );
    const def = row!.def;
    expect(def).toContain("https://famyeg.com/api/ops/orphan-storage-cleanup");
    expect(def).not.toContain("FROM public.settings");
    await asServiceRole(db, async () => {
      await db.query(`SELECT public.famy_invoke_orphan_storage_cleanup('check')`);
    });
    const tickets = await asServiceRole(db, () =>
      queryRows<{ n: string }>(
        db,
        `SELECT count(*)::text AS n FROM public.orphan_storage_cleanup_tickets`,
      ),
    );
    expect(Number(tickets[0]?.n)).toBeGreaterThan(0);
  });
});
