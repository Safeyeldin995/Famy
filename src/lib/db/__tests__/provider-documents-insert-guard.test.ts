import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  asUser,
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
  tryAsUser,
} from "./provider-lifecycle.harness";

/**
 * 20261212210000_provider_documents_insert_guard:
 * 1) a provider cannot INSERT provider_documents rows directly
 *    (docs_self_insert removed); any insert made with a provider JWT (for
 *    example inside a SECURITY DEFINER function) is forced to 'pending' with
 *    review fields cleared, and must stay in the provider's own folder;
 * 2) the normal upload RPC, re-upload, admin review and admin/service inserts
 *    still work;
 * 3) a provider cannot delete the stored file behind an approved document;
 * 4) a signed-in user cannot INSERT a providers row directly
 *    (providers_self_upsert removed).
 */
let db: PGlite;

type DocRow = {
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejected_reason: string | null;
  expires_at: string | null;
  notes: string | null;
};

const docById = async (id: string): Promise<DocRow | undefined> =>
  (
    await queryRows<DocRow>(
      db,
      `SELECT status::text AS status, reviewed_by, reviewed_at, rejected_reason, expires_at, notes
       FROM public.provider_documents WHERE id = $1`,
      [id],
    )
  )[0];

const requiredDocsApproved = async (): Promise<boolean> =>
  (
    await queryRows<{ ok: boolean }>(
      db,
      `SELECT public.provider_required_documents_approved($1) AS ok`,
      [IDS.provider],
    )
  )[0].ok;

const forgedInsertSql = `
  INSERT INTO public.provider_documents (
    id, provider_id, type, storage_path, status, reviewed_by, reviewed_at,
    rejected_reason, expires_at, notes
  ) VALUES (
    $1, $2, $3::public.document_type, $4, 'approved', $5, now(),
    'forged', now() + interval '1 year', 'forged internal note'
  )`;

const docPath = (type: string) => `${IDS.provider}/${type}-${randomUUID()}.jpg`;

/**
 * Runs SQL with the provider's JWT claims but as the table owner, the way a
 * SECURITY DEFINER function called by the provider does. RLS is bypassed, so
 * only the INSERT trigger stands between the caller and the review fields.
 */
async function asProviderInsideDefiner<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec("SAVEPOINT provider_definer");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [IDS.providerUser]);
    await db.query("SELECT set_config('request.jwt.claim.role', 'authenticated', true)");
    const result = await fn();
    await db.query("SELECT set_config('request.jwt.claim.sub', '', true)");
    await db.query("SELECT set_config('request.jwt.claim.role', '', true)");
    await db.exec("RELEASE SAVEPOINT provider_definer");
    return result;
  } catch (error) {
    await db.exec("ROLLBACK TO SAVEPOINT provider_definer");
    await db.query("SELECT set_config('request.jwt.claim.sub', '', true)");
    await db.query("SELECT set_config('request.jwt.claim.role', '', true)");
    await db.exec("RELEASE SAVEPOINT provider_definer");
    throw error;
  }
}

const uploadAsProvider = async (type: string, path: string): Promise<string> =>
  (
    await asUser(db, IDS.providerUser, async () =>
      queryRows<{ id: string }>(
        db,
        `SELECT public.provider_finalize_document_upload($1, $2::public.document_type) AS id`,
        [path, type],
      ),
    )
  )[0].id;

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  await seedDraftProvider(db); // DRAFT provider (editable), customer, admin
}, 180_000);

afterAll(async () => {
  await db?.close();
});

// Each test runs in its own transaction and leaves no rows behind.
beforeEach(async () => {
  await db.exec("BEGIN");
});

afterEach(async () => {
  await db.exec("ROLLBACK");
});

describe("provider_documents INSERT", () => {
  it("a provider cannot insert a document row directly, approved or pending", async () => {
    for (const status of ["approved", "pending"]) {
      const res = await tryAsUser(
        db,
        IDS.providerUser,
        `INSERT INTO public.provider_documents (provider_id, type, storage_path, status)
         VALUES ($1, 'id_card_front', $2, $3::public.verification_status)`,
        [IDS.provider, docPath("id_card_front"), status],
      );
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/row-level security/i);
    }
    const rows = await queryRows(
      db,
      `SELECT 1 FROM public.provider_documents WHERE provider_id = $1`,
      [IDS.provider],
    );
    expect(rows).toHaveLength(0);
    expect(await requiredDocsApproved()).toBe(false);
  });

  it("an insert made with a provider JWT is stored as pending with no reviewer", async () => {
    const front = randomUUID();
    const back = randomUUID();
    await asProviderInsideDefiner(async () => {
      for (const [id, type] of [
        [front, "id_card_front"],
        [back, "id_card_back"],
      ] as const) {
        await db.query(forgedInsertSql, [id, IDS.provider, type, docPath(type), IDS.adminUser]);
      }
    });

    for (const id of [front, back]) {
      expect(await docById(id)).toEqual({
        status: "pending",
        reviewed_by: null,
        reviewed_at: null,
        rejected_reason: null,
        expires_at: null,
        notes: null,
      });
    }
    expect(await requiredDocsApproved()).toBe(false);
  });

  it("an insert made with a provider JWT must stay in the provider's own folder", async () => {
    for (const path of [
      `${IDS.otherProviderUser}/id_card_front.jpg`,
      `${IDS.provider}x/id_card_front.jpg`,
      `${IDS.provider}/../${IDS.otherProviderUser}/id.jpg`,
      "id_card_front.jpg",
    ]) {
      await expect(
        asProviderInsideDefiner(() =>
          db.query(forgedInsertSql, [randomUUID(), IDS.provider, "id_card_front", path, null]),
        ),
      ).rejects.toThrow(/Invalid document path/);
    }
  });

  it("the normal provider upload RPC still creates a pending document, and re-upload replaces it", async () => {
    const first = docPath("id_card_front");
    const second = docPath("id_card_front");

    const firstId = await uploadAsProvider("id_card_front", first);
    expect(firstId).toBeTruthy();
    expect((await docById(firstId))?.status).toBe("pending");

    const secondId = await uploadAsProvider("id_card_front", second);
    const rows = await queryRows<{ id: string; storage_path: string; status: string }>(
      db,
      `SELECT id, storage_path, status::text AS status FROM public.provider_documents
       WHERE provider_id = $1 AND type = 'id_card_front'`,
      [IDS.provider],
    );
    expect(rows).toEqual([{ id: secondId, storage_path: second, status: "pending" }]);
  });

  it("a provider still cannot change review fields afterwards (UPDATE guard intact)", async () => {
    const id = await uploadAsProvider("profile_photo", docPath("profile_photo"));
    await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.provider_documents SET status = 'approved' WHERE id = $1`,
      [id],
    );
    expect((await docById(id))?.status).toBe("pending");
  });

  it("an admin can still approve a provider's pending document", async () => {
    const id = await uploadAsProvider("id_card_front", docPath("id_card_front"));
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_review_provider_document($1, 'approved'::public.verification_status, NULL)`,
      [id],
    );
    expect(res.error).toBeUndefined();
    const doc = await docById(id);
    expect(doc?.status).toBe("approved");
    expect(doc?.reviewed_by).toBe(IDS.adminUser);
    expect(doc?.reviewed_at).not.toBeNull();
  });

  it("admin and service_role inserts keep the review fields they send", async () => {
    const adminDoc = randomUUID();
    const adminRes = await tryAsUser(db, IDS.adminUser, forgedInsertSql, [
      adminDoc,
      IDS.provider,
      "id_card_back",
      docPath("id_card_back"),
      IDS.adminUser,
    ]);
    expect(adminRes.error).toBeUndefined();
    expect((await docById(adminDoc))?.status).toBe("approved");
    expect((await docById(adminDoc))?.reviewed_by).toBe(IDS.adminUser);

    const serviceDoc = randomUUID();
    await asServiceRole(db, () =>
      db.query(forgedInsertSql, [
        serviceDoc,
        IDS.provider,
        "profile_photo",
        docPath("profile_photo"),
        IDS.adminUser,
      ]),
    );
    const service = await docById(serviceDoc);
    expect(service?.status).toBe("approved");
    expect(service?.notes).toBe("forged internal note");
  });
});

describe("provider-documents storage files", () => {
  // Supabase storage has RLS on storage.objects and lets signed-in users reach
  // it; the PGlite stub table does not, so mirror that inside the transaction.
  beforeEach(async () => {
    await db.exec(`
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO authenticated;
      GRANT SELECT, DELETE ON storage.objects TO authenticated;
    `);
  });

  const storeFile = (path: string) =>
    db.query(`INSERT INTO storage.objects (bucket_id, name) VALUES ('provider-documents', $1)`, [
      path,
    ]);

  const reviewAsAdmin = (id: string, status: "approved" | "rejected") =>
    tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_review_provider_document($1, $2::public.verification_status, $3)`,
      [id, status, status === "rejected" ? "الصورة غير واضحة" : null],
    );

  const deleteAsProvider = async (path: string): Promise<number> => {
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `DELETE FROM storage.objects WHERE bucket_id = 'provider-documents' AND name = $1 RETURNING id`,
      [path],
    );
    expect(res.error).toBeUndefined();
    return res.rows!.length;
  };

  const fileExists = async (path: string) =>
    (
      await queryRows(
        db,
        `SELECT 1 FROM storage.objects WHERE bucket_id = 'provider-documents' AND name = $1`,
        [path],
      )
    ).length === 1;

  it("a provider cannot delete the file behind an approved document", async () => {
    const path = docPath("id_card_front");
    await storeFile(path);
    const id = await uploadAsProvider("id_card_front", path);
    expect((await reviewAsAdmin(id, "approved")).error).toBeUndefined();

    const helper = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_storage_file_deletable('provider-documents', $1) AS ok`,
      [path],
    );
    expect(helper.rows![0]!.ok).toBe(false);
    expect(await deleteAsProvider(path)).toBe(0);
    expect(await fileExists(path)).toBe(true);
  });

  it("pending and rejected files can still be deleted", async () => {
    const pendingPath = docPath("id_card_front");
    const rejectedPath = docPath("id_card_back");
    await storeFile(pendingPath);
    await storeFile(rejectedPath);
    await uploadAsProvider("id_card_front", pendingPath);
    const rejectedId = await uploadAsProvider("id_card_back", rejectedPath);
    expect((await reviewAsAdmin(rejectedId, "rejected")).error).toBeUndefined();

    expect(await deleteAsProvider(pendingPath)).toBe(1);
    expect(await deleteAsProvider(rejectedPath)).toBe(1);
    expect(await fileExists(pendingPath)).toBe(false);
    expect(await fileExists(rejectedPath)).toBe(false);
  });

  it("a rejected document is replaced through the normal re-upload flow", async () => {
    const oldPath = docPath("id_card_back");
    await storeFile(oldPath);
    const oldId = await uploadAsProvider("id_card_back", oldPath);
    expect((await reviewAsAdmin(oldId, "rejected")).error).toBeUndefined();

    const prep = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_prepare_document_upload('id_card_back', 'image/jpeg', 1000) AS prep`,
    );
    expect(prep.error).toBeUndefined();
    const newPath = (prep.rows![0]!.prep as { path: string }).path;
    expect(newPath).not.toBe(oldPath);
    expect(newPath.startsWith(`${IDS.provider}/`)).toBe(true);
    await storeFile(newPath);
    const newId = await uploadAsProvider("id_card_back", newPath);

    const rows = await queryRows<{ id: string; status: string }>(
      db,
      `SELECT id, status::text AS status FROM public.provider_documents
       WHERE provider_id = $1 AND type = 'id_card_back'`,
      [IDS.provider],
    );
    expect(rows).toEqual([{ id: newId, status: "pending" }]);
    expect(await deleteAsProvider(oldPath)).toBe(1);
  });

  async function setupRequirement() {
    const [{ id: requirementId }] = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.service_requirements (service_id, code, name_en, name_ar, requirement_type, evidence_required)
       SELECT id, 'qa-evidence-guard', 'First aid', 'إسعافات أولية', 'certification', true
       FROM public.services WHERE slug = 'hourly-babysitting'
       RETURNING id`,
    );
    const evidencePath = () => `${IDS.provider}/requirement-${requirementId}-${randomUUID()}.pdf`;

    // Same calls as useUploadRequirementEvidence (web and mobile): store the
    // file, then upsert the row.
    const tryUploadEvidence = async (path: string) => {
      await storeFile(path);
      return tryAsUser(
        db,
        IDS.providerUser,
        `INSERT INTO public.provider_requirement_fulfillments (provider_id, requirement_id, evidence_storage_path)
         VALUES ($1, $2, $3)
         ON CONFLICT (provider_id, requirement_id) DO UPDATE SET evidence_storage_path = EXCLUDED.evidence_storage_path`,
        [IDS.provider, requirementId, path],
      );
    };
    const uploadEvidence = async (path: string) => {
      expect((await tryUploadEvidence(path)).error).toBeUndefined();
    };
    const setStatusAsAdmin = async (status: string) => {
      const res = await tryAsUser(
        db,
        IDS.adminUser,
        `UPDATE public.provider_requirement_fulfillments SET status = $3, review_notes = 'checked'
         WHERE provider_id = $1 AND requirement_id = $2 RETURNING id`,
        [IDS.provider, requirementId, status],
      );
      expect(res.error).toBeUndefined();
      expect(res.rows).toHaveLength(1);
    };
    const fulfillment = async () =>
      (
        await queryRows<{
          status: string;
          evidence_storage_path: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          review_notes: string | null;
        }>(
          db,
          `SELECT status, evidence_storage_path, reviewed_by, reviewed_at, review_notes
           FROM public.provider_requirement_fulfillments
           WHERE provider_id = $1 AND requirement_id = $2`,
          [IDS.provider, requirementId],
        )
      )[0];
    return { evidencePath, tryUploadEvidence, uploadEvidence, setStatusAsAdmin, fulfillment };
  }

  it("passed or waived requirement evidence cannot be deleted; pending and failed can", async () => {
    const { evidencePath, uploadEvidence, setStatusAsAdmin } = await setupRequirement();

    for (const status of ["passed", "waived"]) {
      const path = evidencePath();
      await uploadEvidence(path);
      await setStatusAsAdmin(status);
      expect(await deleteAsProvider(path)).toBe(0);
      expect(await fileExists(path)).toBe(true);
      await setStatusAsAdmin("pending");
    }

    const pendingPath = evidencePath();
    await uploadEvidence(pendingPath);
    expect(await deleteAsProvider(pendingPath)).toBe(1);

    const failedPath = evidencePath();
    await uploadEvidence(failedPath);
    await setStatusAsAdmin("failed");
    expect(await deleteAsProvider(failedPath)).toBe(1);
  });

  it("repointing a passed or waived row to new evidence sends it back to pending review", async () => {
    const { evidencePath, uploadEvidence, setStatusAsAdmin, fulfillment } =
      await setupRequirement();

    for (const status of ["passed", "waived"]) {
      const reviewed = evidencePath();
      await uploadEvidence(reviewed);
      await setStatusAsAdmin(status);
      expect((await fulfillment())?.reviewed_by).toBe(IDS.adminUser);

      // A plain UPDATE through prf_provider_write, not only the upsert.
      const swapped = evidencePath();
      await storeFile(swapped);
      const res = await tryAsUser(
        db,
        IDS.providerUser,
        `UPDATE public.provider_requirement_fulfillments SET evidence_storage_path = $2
         WHERE provider_id = $1 RETURNING id`,
        [IDS.provider, swapped],
      );
      expect(res.error).toBeUndefined();
      expect(await fulfillment()).toEqual({
        status: "pending",
        evidence_storage_path: swapped,
        reviewed_by: null,
        reviewed_at: null,
        review_notes: null,
      });
    }
  });

  it("a provider edit that keeps the same evidence keeps the review", async () => {
    const { evidencePath, uploadEvidence, setStatusAsAdmin, fulfillment } =
      await setupRequirement();
    const path = evidencePath();
    await uploadEvidence(path);
    await setStatusAsAdmin("passed");
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.provider_requirement_fulfillments SET notes = 'updated note'
       WHERE provider_id = $1 RETURNING id`,
      [IDS.provider],
    );
    expect(res.error).toBeUndefined();
    const row = await fulfillment();
    expect(row?.status).toBe("passed");
    expect(row?.reviewed_by).toBe(IDS.adminUser);
    expect(row?.review_notes).toBe("checked");
  });

  it("evidence outside the provider's own folder is refused", async () => {
    const { tryUploadEvidence, fulfillment } = await setupRequirement();
    for (const path of [
      `${IDS.otherProviderUser}/requirement.pdf`,
      `${IDS.provider}x/requirement.pdf`,
      `${IDS.provider}/../${IDS.otherProviderUser}/requirement.pdf`,
      "requirement.pdf",
    ]) {
      const res = await tryUploadEvidence(path);
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/Invalid evidence path/);
    }
    expect(await fulfillment()).toBeUndefined();
  });

  it("a normal evidence re-upload still works and returns a failed row to pending", async () => {
    const { evidencePath, uploadEvidence, setStatusAsAdmin, fulfillment } =
      await setupRequirement();
    const failedPath = evidencePath();
    await uploadEvidence(failedPath);
    await setStatusAsAdmin("failed");

    const replacement = evidencePath();
    await uploadEvidence(replacement);
    const row = await fulfillment();
    expect(row?.status).toBe("pending");
    expect(row?.evidence_storage_path).toBe(replacement);
    expect(row?.reviewed_by).toBeNull();
    expect(await deleteAsProvider(failedPath)).toBe(1);
    expect(await fileExists(replacement)).toBe(true);
  });
});

describe("providers INSERT", () => {
  it("a signed-in user cannot create an approved, verified provider row directly", async () => {
    const res = await tryAsUser(
      db,
      IDS.customer,
      `INSERT INTO public.providers (profile_id, hourly_rate, onboarding_status, is_verified, is_top_pro, is_active)
       VALUES ($1, 150, 'APPROVED', true, true, true)`,
      [IDS.customer],
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/row-level security/i);
    const rows = await queryRows(db, `SELECT 1 FROM public.providers WHERE profile_id = $1`, [
      IDS.customer,
    ]);
    expect(rows).toHaveLength(0);
  });
});
