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
 * 1) a provider cannot INSERT a provider_documents row that is already
 *    reviewed: status is forced to 'pending' and review fields are cleared;
 * 2) the normal upload RPC, admin review and admin/service inserts still work;
 * 3) a signed-in user cannot INSERT a providers row directly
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

describe("provider_documents INSERT guard", () => {
  it("a provider insert with status approved is stored as pending with no reviewer", async () => {
    const front = randomUUID();
    const back = randomUUID();
    for (const [id, type] of [
      [front, "id_card_front"],
      [back, "id_card_back"],
    ] as const) {
      const res = await tryAsUser(db, IDS.providerUser, forgedInsertSql, [
        id,
        IDS.provider,
        type,
        `${IDS.provider}/${type}-${id}.jpg`,
        IDS.adminUser,
      ]);
      expect(res.error).toBeUndefined();
    }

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

  it("a provider still cannot change review fields afterwards (UPDATE guard intact)", async () => {
    const id = randomUUID();
    expect(
      (
        await tryAsUser(db, IDS.providerUser, forgedInsertSql, [
          id,
          IDS.provider,
          "profile_photo",
          `${IDS.provider}/photo-${id}.jpg`,
          null,
        ])
      ).error,
    ).toBeUndefined();
    await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.provider_documents SET status = 'approved' WHERE id = $1`,
      [id],
    );
    expect((await docById(id))?.status).toBe("pending");
  });

  it("the normal provider upload RPC still creates a pending document, and re-upload replaces it", async () => {
    const first = `${IDS.provider}/id_card_front-${randomUUID()}.jpg`;
    const second = `${IDS.provider}/id_card_front-${randomUUID()}.jpg`;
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

  it("an admin can still approve a provider's pending document", async () => {
    const id = await uploadAsProvider(
      "id_card_front",
      `${IDS.provider}/id_card_front-${randomUUID()}.jpg`,
    );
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
      `${IDS.provider}/back-${adminDoc}.jpg`,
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
        `${IDS.provider}/photo-${serviceDoc}.jpg`,
        IDS.adminUser,
      ]),
    );
    const service = await docById(serviceDoc);
    expect(service?.status).toBe("approved");
    expect(service?.notes).toBe("forged internal note");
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
