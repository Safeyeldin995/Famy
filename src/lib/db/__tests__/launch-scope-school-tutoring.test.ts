import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
  tryAsUser,
} from "./provider-lifecycle.harness";

// Launch scope (28 Nov 2026): school tutoring is switched off from one admin
// switch (categories.is_active) and comes back, with nothing lost, when it is on.
const MIGRATION = "20261128220000_launch_scope_hide_school_tutoring.sql";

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

async function one(sql: string, params?: unknown[]): Promise<string> {
  const rows = await queryRows<{ id: string }>(db, sql, params);
  if (!rows[0]) throw new Error(`missing row for ${sql}`);
  return rows[0].id;
}

async function setTutoring(active: boolean) {
  await db.query(`UPDATE public.categories SET is_active = $1 WHERE slug = 'tutoring'`, [active]);
}

async function seedApprovedTeacher() {
  await seedDraftProvider(db);
  // The replayed catalog ships Quran lessons inactive; Production has it on.
  await db.exec(`UPDATE public.services SET is_active = true WHERE slug = 'quran-lessons'`);
  const school = await one(`SELECT id FROM public.services WHERE slug = 'school-subject-tutoring'`);
  const quran = await one(`SELECT id FROM public.services WHERE slug = 'quran-lessons'`);
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition', '1', true);
    UPDATE public.providers
       SET onboarding_status = 'APPROVED', offering_mode = 'online'
     WHERE id = '${IDS.provider}';
    SELECT set_config('app.onboarding_status_transition', '', true);
  `);
  // Same path as provider_request_service; eligibility reads the row whatever its status.
  await db.query(`SELECT set_config('app.provider_service_request', '1', true)`);
  await db.query(
    `INSERT INTO public.provider_services (provider_id, service_id, status)
     VALUES ($1, $2, 'pending'), ($1, $3, 'pending')
     ON CONFLICT (provider_id, service_id) DO NOTHING`,
    [IDS.provider, school, quran],
  );
  await db.query(`SELECT set_config('app.provider_service_request', '', true)`);
  return { school, quran };
}

async function serviceActive(serviceId: string): Promise<{ active: boolean; reasons: string[] }> {
  const rows = await queryRows<{ service_active: boolean; failure_reasons: string[] }>(
    db,
    `SELECT service_active, failure_reasons
       FROM public.marketplace_eligibility_internal($1, $2, NULL, 'online')`,
    [IDS.provider, serviceId],
  );
  return { active: rows[0]!.service_active, reasons: rows[0]!.failure_reasons };
}

async function demandFor(service: string, customer: string) {
  const subject = await one(
    `SELECT tss.subject_id AS id FROM public.teaching_subject_services tss
      WHERE tss.service_id = $1 LIMIT 1`,
    [service],
  );
  await db.query(
    `INSERT INTO public.tutor_demand_requests
       (customer_id, service_id, subject_id, service_mode)
     VALUES ($1, $2, $3, 'online')`,
    [customer, service, subject],
  );
}

async function insightServices(): Promise<string[]> {
  const res = await tryAsUser(
    db,
    IDS.providerUser,
    `SELECT service_id FROM public.provider_tutor_demand_insights()`,
  );
  if (!res.ok) throw new Error(String(res.error));
  return [...new Set((res.rows ?? []).map((r) => String(r.service_id)))];
}

describe("launch scope: school tutoring switch", () => {
  it("switches the category off without deleting anything", () => {
    const sql = readFileSync(path.resolve("supabase/migrations", MIGRATION), "utf8");
    expect(sql).toMatch(/UPDATE public\.categories\s+SET is_active = false/);
    expect(sql).toContain("WHERE slug = 'tutoring'");
    expect(sql).not.toMatch(/DELETE FROM/i);
    expect(sql).toContain("(c.service_is_active AND c.category_is_active) AS service_active");
  });

  it("makes school tutoring unavailable while off, keeps Quran, and restores it when on", async () => {
    const { school, quran } = await seedApprovedTeacher();

    await setTutoring(false);
    const off = await serviceActive(school);
    expect(off.active).toBe(false);
    expect(off.reasons).toContain("Service is inactive or hidden from Customers");
    expect((await serviceActive(quran)).active).toBe(true);

    await setTutoring(true);
    expect((await serviceActive(school)).active).toBe(true);
    expect((await serviceActive(quran)).active).toBe(true);
  });

  it("shows tutors only demand for categories that are on", async () => {
    const { school, quran } = await seedApprovedTeacher();
    await demandFor(school, IDS.customer);
    await demandFor(quran, IDS.customer);

    await setTutoring(false);
    expect(await insightServices()).toEqual([quran]);

    await setTutoring(true);
    expect((await insightServices()).sort()).toEqual([school, quran].sort());
  });

  it("keeps the signatures, security definer and pinned search_path", async () => {
    const rows = await queryRows<{ proname: string; definer: boolean; path: string[] | null }>(
      db,
      `SELECT proname, prosecdef AS definer, proconfig AS path FROM pg_proc
        WHERE proname IN ('marketplace_eligibility_internal', 'provider_tutor_demand_insights')
        ORDER BY proname`,
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.definer).toBe(true);
      expect(row.path).toContain("search_path=public");
    }
    const anon = await queryRows<{ anon: boolean }>(
      db,
      `SELECT has_function_privilege('anon', 'public.provider_tutor_demand_insights()', 'EXECUTE') AS anon`,
    );
    expect(anon[0]!.anon).toBe(false);
  });
});
