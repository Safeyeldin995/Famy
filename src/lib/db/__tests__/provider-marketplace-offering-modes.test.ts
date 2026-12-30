import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asUser,
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
} from "./provider-lifecycle.harness";

const MIGRATION = "20261231120000_provider_marketplace_offering_modes.sql";

let db: PGlite;

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  const sql = readFileSync(
    path.join(process.cwd(), "supabase", "migrations", MIGRATION),
    "utf8",
  );
  await db.exec(sql);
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

async function rpcRows(offering: string) {
  await seedDraftProvider(db);
  await asUser(db, IDS.adminUser, async () => {
    await db.exec(
      `UPDATE public.provider_services SET status = 'approved' WHERE provider_id = '${IDS.provider}';`,
    );
  });
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition', '1', true);
    UPDATE public.providers
       SET onboarding_status = 'APPROVED', offering_mode = '${offering}', is_verified = true, is_active = true
     WHERE id = '${IDS.provider}';
    SELECT set_config('app.onboarding_status_transition', '', true);
  `);
  return asUser(db, IDS.providerUser, async () =>
    queryRows<{ service_mode: string; is_eligible: boolean; failure_reasons: string[] }>(
      db,
      `SELECT service_mode, is_eligible, failure_reasons
         FROM public.provider_marketplace_eligibility($1::uuid)`,
      [IDS.provider],
    ),
  );
}

describe("provider_marketplace_eligibility offering modes", () => {
  it("online-only checks online mode only", async () => {
    const rows = await rpcRows("online");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.service_mode === "online")).toBe(true);
    expect(rows.some((r) => (r.failure_reasons ?? []).join(" ").includes("zone"))).toBe(false);
  });

  it("in_person-only checks in_person mode only", async () => {
    const rows = await rpcRows("in_person");
    expect(rows.every((r) => r.service_mode === "in_person")).toBe(true);
  });

  it("both returns two rows per configured service", async () => {
    const rows = await rpcRows("both");
    const modes = new Set(rows.map((r) => r.service_mode));
    expect(modes.has("online")).toBe(true);
    expect(modes.has("in_person")).toBe(true);
  });
});