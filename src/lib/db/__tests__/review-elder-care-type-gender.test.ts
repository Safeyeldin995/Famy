import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  approveProviderApplication,
  asUser,
  createProviderLifecycleDb,
  fillOnboardingSections,
  IDS,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";

// PR #919: a provider under review must be able to set the elder care type
// and gender that admin approval needs; everything else stays locked.
let db: PGlite;

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function status(): Promise<string> {
  const rows = await queryRows<{ s: string }>(
    db,
    `SELECT onboarding_status::text AS s FROM public.providers WHERE id = $1`,
    [IDS.provider],
  );
  return rows[0].s;
}

async function clearServerFlags() {
  for (const flag of [
    "app.onboarding_status_transition",
    "app.provider_deferred_save",
    "app.elder_care_terms_update",
    "app.max_children_declaration",
  ]) {
    await db.query("SELECT set_config($1, '', true)", [flag]);
  }
}

describe("review-time elder care type and gender", () => {
  it("lets a provider under review set care type and gender, keeps other fields locked, then approves", async () => {
    await db.exec("BEGIN");
    try {
      const seed = await seedDraftProvider(db);
      const elder = await queryRows<{ id: string }>(
        db,
        `SELECT id FROM public.services WHERE slug = 'elderly-daily-assistance' LIMIT 1`,
      );
      const elderId = elder[0].id;
      await db.exec(`
      INSERT INTO public.settings (key, value) VALUES ('elder_care_allow_companions', 'true'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
      INSERT INTO public.settings (key, value) VALUES ('elder_care_companion_price_range', '{"min": 100, "max": 300}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
      UPDATE public.provider_services SET service_id = '${elderId}', status = 'pending', price_override = 250
       WHERE provider_id = '${IDS.provider}' AND service_id = '${seed.serviceId}';
      INSERT INTO public.zone_services (zone_id, service_id) SELECT '${IDS.zone}', '${elderId}'
      ON CONFLICT DO NOTHING;
      UPDATE public.providers SET hourly_rate = 250 WHERE id = '${IDS.provider}';
      -- The apply wizard asks the care type and gender before submit (one requirement list,
      -- 20261217090000); the review-time edit below still changes both.
      UPDATE public.provider_onboarding_details SET gender = 'male' WHERE provider_id = '${IDS.provider}';
      SELECT set_config('app.onboarding_internal_call','1',true);
      UPDATE public.providers SET care_type = 'companion' WHERE id = '${IDS.provider}';
    `);
      await fillOnboardingSections(db, IDS.zone, elderId);
      const submitted = await submitOnboarding(db);
      expect(submitted.ok, JSON.stringify(submitted.errors ?? {})).toBe(true);
      expect(await status()).toBe("SUBMITTED");
      // The test runs in one transaction: clear the transaction-local flags that
      // seeding and submit left behind, so the guards see a normal request.
      await clearServerFlags();

      // Approval is blocked while the care type is missing.
      const blocked = await tryAsUser(
        db,
        IDS.adminUser,
        `SELECT public.admin_provider_onboarding_action($1, 'approve', NULL, NULL, NULL)`,
        [IDS.provider],
      );
      expect(blocked.ok).toBe(false);

      // 1. The elder care type can be set under review.
      const terms = await tryAsUser(
        db,
        IDS.providerUser,
        `SELECT public.provider_set_elder_care_terms('companion'::public.provider_care_type, ARRAY[]::text[])`,
      );
      expect(terms.ok, terms.error).toBe(true);

      // 2. The exemption covers care type only: another column under the same flag is refused.
      // Run as the table owner (no RLS) with the provider's JWT so only the guard decides.
      await db.exec("SAVEPOINT other_field");
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [IDS.providerUser]);
      await clearServerFlags();
      await db.query("SELECT set_config('app.elder_care_terms_update', '1', true)");
      await expect(
        db.query(`UPDATE public.providers SET bio_en = 'changed under review' WHERE id = $1`, [
          IDS.provider,
        ]),
      ).rejects.toThrow(/read-only while under review/);
      await db.exec("ROLLBACK TO SAVEPOINT other_field");
      await clearServerFlags();

      // Gender: only the values the app sends.
      const badGender = await tryAsUser(
        db,
        IDS.providerUser,
        `SELECT public.provider_save_onboarding_section('personal', '{"gender":"robot"}'::jsonb)`,
      );
      expect(badGender.ok).toBe(false);
      expect(badGender.error).toMatch(/PROVIDER_GENDER_INVALID/);
      const gender = await tryAsUser(
        db,
        IDS.providerUser,
        `SELECT public.provider_save_onboarding_section('personal', '{"gender":"female","date_of_birth":"1990-05-01"}'::jsonb)`,
      );
      expect(gender.ok, gender.error).toBe(true);
      await db.exec("SAVEPOINT gender_check");
      await expect(
        db.exec(
          `UPDATE public.provider_onboarding_details SET gender = 'robot' WHERE provider_id = '${IDS.provider}'`,
        ),
      ).rejects.toThrow(/provider_onboarding_details_gender_check/);
      await db.exec("ROLLBACK TO SAVEPOINT gender_check");

      const saved = await queryRows<{ care_type: string; gender: string; dob: string }>(
        db,
        `SELECT p.care_type::text AS care_type, d.gender, d.date_of_birth::text AS dob
         FROM public.providers p JOIN public.provider_onboarding_details d ON d.provider_id = p.id
        WHERE p.id = $1`,
        [IDS.provider],
      );
      expect(saved[0]).toEqual({ care_type: "companion", gender: "female", dob: "1990-05-01" });

      // 3. With DOB, gender and care type set, admin approval passes.
      await approveProviderApplication(db);
      expect(await status()).toBe("APPROVED");
    } finally {
      await db.exec("ROLLBACK");
    }
  }, 180_000);
});
