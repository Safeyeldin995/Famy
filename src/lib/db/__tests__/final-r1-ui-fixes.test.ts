import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asUser,
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
} from "./provider-lifecycle.harness";

// Final audit round 1 (#602, #606, #588, #589, #590):
// migration 20261129100000_final_r1_ui_fixes.sql.

let db: PGlite;

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("BEGIN");
});

afterEach(async () => {
  await db.exec("ROLLBACK");
});

async function firstId(sql: string, params?: unknown[]): Promise<string> {
  const rows = await queryRows<{ id: string }>(db, sql, params);
  if (!rows[0]) throw new Error(`missing row for ${sql}`);
  return rows[0].id;
}

async function setTutoring(active: boolean) {
  await db.query(`UPDATE public.categories SET is_active = $1 WHERE slug = 'tutoring'`, [active]);
}

/** An approved provider with one approved school capability and an approved school service. */
async function seedSchoolCapability() {
  await seedDraftProvider(db);
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition', '1', true);
    UPDATE public.providers
       SET onboarding_status = 'APPROVED', offering_mode = 'online', is_active = true
     WHERE id = '${IDS.provider}';
    SELECT set_config('app.onboarding_status_transition', '', true);
  `);
  const school = await firstId(
    `SELECT id FROM public.services WHERE slug = 'school-subject-tutoring'`,
  );
  const tax = (
    await queryRows<{ subject_id: string; curriculum_id: string; level_id: string }>(
      db,
      `SELECT ts.id AS subject_id, tc.id AS curriculum_id, tl.id AS level_id
         FROM public.teaching_subjects ts
         JOIN public.teaching_subject_services tss ON tss.subject_id = ts.id AND tss.service_id = $1
        CROSS JOIN public.teaching_curricula tc
        CROSS JOIN public.teaching_levels tl
        LIMIT 1`,
      [school],
    )
  )[0]!;
  await db.query(
    `INSERT INTO public.provider_teaching_capabilities (
       provider_id, service_id, subject_id, curriculum_id, level_id,
       session_duration_min, session_price, status
     ) VALUES ($1, $2, $3, $4, $5, 120, 400, 'approved')
     ON CONFLICT (provider_id, service_id, subject_id, curriculum_id, level_id)
     DO UPDATE SET status = 'approved'`,
    [IDS.provider, school, tax.subject_id, tax.curriculum_id, tax.level_id],
  );
  await db.query(`SELECT set_config('app.provider_service_request', '1', true)`);
  await db.query(
    `INSERT INTO public.provider_services (provider_id, service_id, status)
     VALUES ($1, $2, 'pending')
     ON CONFLICT (provider_id, service_id) DO NOTHING`,
    [IDS.provider, school],
  );
  await db.query(`SELECT set_config('app.provider_service_request', '', true)`);
  const psId = await firstId(
    `SELECT id FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
    [IDS.provider, school],
  );
  await asUser(db, IDS.adminUser, () =>
    db.query(`SELECT public.admin_set_provider_service_status($1, 'approved', NULL)`, [psId]),
  );
  return { school };
}

async function capabilitiesSeenAs(role: "anon" | "customer" | "owner" | "admin") {
  const sql = `SELECT count(*)::int AS n FROM public.provider_teaching_capabilities WHERE provider_id = $1`;
  if (role === "anon") {
    await db.exec("SAVEPOINT anon_read");
    await db.query("SELECT set_config('request.jwt.claim.sub', '', true)");
    await db.exec("SET LOCAL ROLE anon");
    const rows = await queryRows<{ n: number }>(db, sql, [IDS.provider]);
    await db.exec("RESET ROLE");
    await db.exec("RELEASE SAVEPOINT anon_read");
    return rows[0]!.n;
  }
  const user =
    role === "customer" ? IDS.customer : role === "owner" ? IDS.providerUser : IDS.adminUser;
  return asUser(
    db,
    user,
    async () => (await queryRows<{ n: number }>(db, sql, [IDS.provider]))[0]!.n,
  );
}

describe("#602 school capabilities are hidden while school tutoring is off", () => {
  it("customers and guests see them only while the category is on; owner and admin always", async () => {
    await seedSchoolCapability();

    await setTutoring(true);
    expect(await capabilitiesSeenAs("anon")).toBe(1);
    expect(await capabilitiesSeenAs("customer")).toBe(1);

    await setTutoring(false);
    expect(await capabilitiesSeenAs("anon")).toBe(0);
    expect(await capabilitiesSeenAs("customer")).toBe(0);
    expect(await capabilitiesSeenAs("owner")).toBe(1);
    expect(await capabilitiesSeenAs("admin")).toBe(1);

    await setTutoring(true);
    expect(await capabilitiesSeenAs("customer")).toBe(1);
  });
});

describe("#590 tutors missing teaching data ignore switched-off categories", () => {
  it("does not count a school-only tutor while school tutoring is off", async () => {
    const { school } = await seedSchoolCapability();
    await db.query(
      `DELETE FROM public.provider_teaching_capabilities WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, school],
    );
    const count = () =>
      asUser(
        db,
        IDS.adminUser,
        async () =>
          (
            await queryRows<{ n: number }>(
              db,
              `SELECT item_count::int AS n FROM public.admin_work_queue_counts()
              WHERE queue = 'tutors_missing_teaching_data'`,
            )
          )[0]!.n,
      );
    await setTutoring(true);
    const on = await count();
    await setTutoring(false);
    expect(await count()).toBe(on - 1);
  });
});

describe("#588 pending certificates in «مطلوب منك»", () => {
  it("counts providers with a pending certificate and lists the same providers", async () => {
    await seedSchoolCapability();
    const counts = async () =>
      asUser(db, IDS.adminUser, async () => {
        const n = (
          await queryRows<{ n: number }>(
            db,
            `SELECT item_count::int AS n FROM public.admin_work_queue_counts()
              WHERE queue = 'pending_certificates'`,
          )
        )[0]!.n;
        const ids = await queryRows<{ provider_id: string }>(
          db,
          `SELECT provider_id FROM public.admin_work_queue_provider_ids('pending_certificates')`,
        );
        return { n, ids: ids.map((r) => r.provider_id) };
      });
    const before = await counts();
    await db.query(
      `INSERT INTO public.provider_certificates (provider_id, title, issuer, file_path, status)
       VALUES ($1::uuid, 'Ijazah', 'Al-Azhar', $1::text || '/cert-1.pdf', 'pending'),
              ($1::uuid, 'Second', 'Institute', $1::text || '/cert-2.pdf', 'pending')`,
      [IDS.provider],
    );
    const after = await counts();
    expect(after.n).toBe(before.n + 1);
    expect(after.ids).toContain(IDS.provider);
    expect(after.ids.length).toBe(after.n);
  });
});

describe("#589 tutor campaign audience", () => {
  it("excludes school-only tutors while school tutoring is off and inactive providers", async () => {
    await seedSchoolCapability();
    const audience = async () =>
      (
        await queryRows<{ id: string }>(
          db,
          `SELECT a AS id FROM public.famy_campaign_audience('providers_tutoring') a`,
        )
      ).map((r) => r.id);
    await setTutoring(true);
    expect(await audience()).toContain(IDS.providerUser);
    await setTutoring(false);
    expect(await audience()).not.toContain(IDS.providerUser);
    await setTutoring(true);
    await db.query(`UPDATE public.providers SET is_active = false WHERE id = $1`, [IDS.provider]);
    expect(await audience()).not.toContain(IDS.providerUser);
  });
});

describe("#606 payment instructions", () => {
  it("uses plain Egyptian Arabic with no diacritics or Latin brand", async () => {
    const rows = await queryRows<{ code: string; instructions_ar: string | null }>(
      db,
      `SELECT code, instructions_ar FROM public.payment_methods
        WHERE code IN ('cash_on_delivery', 'instapay')`,
    );
    for (const row of rows) {
      expect(row.instructions_ar).toBeTruthy();
      expect(row.instructions_ar).not.toMatch(new RegExp("[\\u064B-\\u0652]"));
      expect(row.instructions_ar).not.toMatch(/Famy/);
      expect(row.instructions_ar!.trim().endsWith(".")).toBe(false);
    }
  });
});
