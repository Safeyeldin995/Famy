import { afterEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  approveProviderApplication,
  createProviderLifecycleDb,
  fillOnboardingSections,
  IDS,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";
import { readMigrationFile } from "./migration-replay.harness";

const MIGRATION = "20261228220000_elder_care_launch_zones.sql";
const ZONE_SHEIKH = "42029fe4-cfa6-4830-b5d9-41a9c9ac4abc";
const ZONE_OCTOBER = "f3ac22d0-2cd8-4f9a-a633-69a2840aaa79";
const ELDER_SLUGS = [
  "elderly-companionship",
  "elderly-daily-assistance",
  "elderly-overnight-assistance",
  "elderly-doctor-escort",
] as const;
const DAILY = "elderly-daily-assistance";

const migrationSql = () => readMigrationFile(MIGRATION);

async function elderLinkCount(db: PGlite): Promise<number> {
  const rows = await queryRows<{ n: number }>(
    db,
    `SELECT count(*)::int AS n
       FROM public.zone_services zs
       JOIN public.services s ON s.id = zs.service_id
      WHERE zs.zone_id IN ($1::uuid, $2::uuid)
        AND s.slug = ANY($3::text[])`,
    [ZONE_SHEIKH, ZONE_OCTOBER, ELDER_SLUGS],
  );
  return rows[0]?.n ?? 0;
}

async function seedLaunchZones(db: PGlite) {
  await db.exec(`
    INSERT INTO public.zones (
      id, name_en, name_ar, is_active, boundary_type, center_lat, center_lng, radius_km, travel_fee
    ) VALUES
      ('${ZONE_SHEIKH}', 'Sheikh Zayed', 'الشيخ زايد', true, 'circle', 30.03, 30.97, 30, 0),
      ('${ZONE_OCTOBER}', '6th of October', '6 أكتوبر', true, 'circle', 29.95, 30.92, 25, 0)
    ON CONFLICT (id) DO UPDATE SET is_active = EXCLUDED.is_active;
  `);
}

async function tryMigration(db: PGlite) {
  await db.exec("BEGIN");
  try {
    await db.exec(migrationSql());
    await db.exec("COMMIT");
    return { ok: true as const, error: undefined };
  } catch (error) {
    await db.exec("ROLLBACK");
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function serviceId(db: PGlite, slug: string): Promise<string> {
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = $1 LIMIT 1`,
    [slug],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error(`missing service ${slug}`);
  return id;
}

async function seedVerifiedNurseInLaunchZone(db: PGlite, launchZoneId: string) {
  const dailyId = await serviceId(db, DAILY);
  await seedDraftProvider(db);
  await db.exec(`
    DELETE FROM public.zone_providers WHERE provider_id = '${IDS.provider}';
    DELETE FROM public.zone_services zs
      USING public.services s
      WHERE zs.zone_id = '${launchZoneId}'
        AND s.id = zs.service_id
        AND s.slug LIKE 'elderly-%';
    UPDATE public.settings SET value = 'true'::jsonb WHERE key = 'elder_care_allow_companions';
    UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = '${IDS.provider}';
    INSERT INTO public.zone_providers (zone_id, provider_id) VALUES ('${launchZoneId}', '${IDS.provider}')
    ON CONFLICT DO NOTHING;
    DELETE FROM public.provider_services WHERE provider_id = '${IDS.provider}';
    INSERT INTO public.provider_documents (provider_id, type, storage_path, status) VALUES
      ('${IDS.provider}', 'nursing_syndicate_card', '${IDS.provider}/syndicate.jpg', 'approved'),
      ('${IDS.provider}', 'nursing_qualification', '${IDS.provider}/qualification.jpg', 'approved');
    INSERT INTO public.provider_services (provider_id, service_id, status, price_override)
    VALUES ('${IDS.provider}', '${dailyId}', 'pending', 300);
    INSERT INTO public.family_members (
      id, customer_id, full_name, relationship, date_of_birth, is_active,
      medications, elder_mobility, allergies, medical_notes, clinical_health_consent_at
    ) VALUES (
      '00000000-0000-0000-0000-00000000e702', '${IDS.customer}', 'Elder Parent', 'mother',
      DATE '1950-01-01', true, 'None', 'assisted', 'None', 'None', NOW()
    ) ON CONFLICT (id) DO NOTHING;
  `);
  const terms = await tryAsUser(
    db,
    IDS.providerUser,
    `SELECT public.provider_set_elder_care_terms('nurse'::public.provider_care_type, '{}'::text[])`,
  );
  expect(terms.error).toBeUndefined();
  await fillOnboardingSections(db, launchZoneId, dailyId);
  expect((await submitOnboarding(db)).ok).toBe(true);
  await approveProviderApplication(db);
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition', '1', false);
    UPDATE public.providers SET is_verified = true WHERE id = '${IDS.provider}';
    SELECT set_config('app.onboarding_status_transition', '', false);
  `);
}

async function guestSlugs(db: PGlite, zoneId: string): Promise<string[]> {
  const rows = await queryRows<{ service_slug: string }>(
    db,
    `SELECT service_slug FROM public.guest_search_marketplace_providers($1::uuid, NULL)`,
    [zoneId],
  );
  return rows.map((r) => r.service_slug);
}

describe("20261228220000 elder care launch zones", () => {
  let db: PGlite | undefined;

  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it("without the launch zones it adds nothing and does not fail", async () => {
    db = await createProviderLifecycleDb();
    await expect(db.exec(migrationSql())).resolves.toBeDefined();
    expect(await elderLinkCount(db)).toBe(0);
  }, 180_000);

  it("with both zones and the four services adds exactly eight links and leaves other zone_services alone", async () => {
    db = await createProviderLifecycleDb();
    await seedLaunchZones(db);
    const babysittingId = await serviceId(db, "hourly-babysitting");
    await db.exec(`
      INSERT INTO public.zones (
        id, name_en, name_ar, is_active, boundary_type, center_lat, center_lng, radius_km, travel_fee
      ) VALUES ('${IDS.zone}', 'Fixture Zone', 'منطقة', true, 'circle', 30.05, 31.25, 25, 0)
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.zone_services (zone_id, service_id) VALUES ('${IDS.zone}', '${babysittingId}')
      ON CONFLICT DO NOTHING;
    `);
    const companionId = await serviceId(db, "elderly-companionship");
    await db.exec(`
      INSERT INTO public.zone_services (zone_id, service_id) VALUES ('${ZONE_SHEIKH}', '${companionId}')
      ON CONFLICT DO NOTHING;
    `);
    expect(await elderLinkCount(db)).toBe(1);

    const otherBefore = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.zone_services WHERE zone_id = $1::uuid`,
      [IDS.zone],
    );
    await db.exec(migrationSql());
    expect(await elderLinkCount(db)).toBe(8);
    const otherAfter = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.zone_services WHERE zone_id = $1::uuid`,
      [IDS.zone],
    );
    expect(otherAfter[0]?.n).toBe(otherBefore[0]?.n);
  }, 180_000);

  it("can run a second time without adding rows", async () => {
    db = await createProviderLifecycleDb();
    await seedLaunchZones(db);
    await db.exec(migrationSql());
    const afterFirst = await elderLinkCount(db);
    await db.exec(migrationSql());
    expect(await elderLinkCount(db)).toBe(afterFirst);
    expect(afterFirst).toBe(8);
  }, 180_000);

  it("fails and adds nothing when only one launch zone is active", async () => {
    db = await createProviderLifecycleDb();
    await seedLaunchZones(db);
    await db.exec(`UPDATE public.zones SET is_active = false WHERE id = '${ZONE_OCTOBER}'`);

    const res = await tryMigration(db);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/expected 2 zones and 4 services/);
    expect(await elderLinkCount(db)).toBe(0);
  }, 180_000);

  it("fails and adds nothing when one launch zone is missing", async () => {
    db = await createProviderLifecycleDb();
    await db.exec(`
      INSERT INTO public.zones (
        id, name_en, name_ar, is_active, boundary_type, center_lat, center_lng, radius_km, travel_fee
      ) VALUES ('${ZONE_SHEIKH}', 'Sheikh Zayed', 'الشيخ زايد', true, 'circle', 30.03, 30.97, 30, 0)
      ON CONFLICT (id) DO NOTHING;
    `);

    const res = await tryMigration(db);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/expected 2 zones and 4 services/);
    expect(await elderLinkCount(db)).toBe(0);
  }, 180_000);

  it("lists a verified nurse in a launch zone only after the migration links elder care", async () => {
    db = await createProviderLifecycleDb();
    await db.exec("BEGIN");
    try {
      await seedLaunchZones(db);
      await seedVerifiedNurseInLaunchZone(db, ZONE_SHEIKH);

      expect(await guestSlugs(db, ZONE_SHEIKH)).toEqual([]);

      await db.exec(migrationSql());

      expect(await guestSlugs(db, ZONE_SHEIKH)).toContain(DAILY);
      const guest = await queryRows<{ id: string }>(
        db,
        `SELECT id FROM public.guest_search_marketplace_providers($1::uuid, NULL)
          WHERE service_slug = $2`,
        [ZONE_SHEIKH, DAILY],
      );
      expect(guest.map((r) => r.id)).toEqual([IDS.provider]);
    } finally {
      await db.exec("ROLLBACK");
    }
  }, 180_000);
});
