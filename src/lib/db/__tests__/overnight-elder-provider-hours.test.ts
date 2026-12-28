import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  addPackageWorkingHours,
  defaultWorkingHours,
  ELDERLY_OVERNIGHT_SLUG,
} from "@/lib/provider/setupHelpers";
import {
  approveProviderApplication,
  asUser,
  createProviderLifecycleDb,
  fillOnboardingSections,
  IDS,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
} from "./provider-lifecycle.harness";

let db: PGlite;

const overnightElderService = {
  slug: ELDERLY_OVERNIGHT_SLUG,
  pricing_model: "fixed",
  fixed_start_time: "18:00",
  duration_min: 720,
};

async function elderServiceId(): Promise<string> {
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = $1 LIMIT 1`,
    [ELDERLY_OVERNIGHT_SLUG],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("overnight elder service missing");
  return id;
}

async function seedApprovedOvernightNurse() {
  const seed = await seedDraftProvider(db);
  const serviceId = await elderServiceId();
  await db.exec(`
    UPDATE public.provider_services SET service_id = '${serviceId}', status = 'pending'
     WHERE provider_id = '${IDS.provider}' AND service_id = '${seed.serviceId}';
    INSERT INTO public.zone_services (zone_id, service_id)
    SELECT '${IDS.zone}', '${serviceId}'
    ON CONFLICT DO NOTHING;
    UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = '${IDS.provider}';
    UPDATE public.providers SET hourly_rate = 1200 WHERE id = '${IDS.provider}';
    UPDATE public.provider_services SET price_override = 1200
     WHERE provider_id = '${IDS.provider}' AND service_id = '${serviceId}';
  `);
  await fillOnboardingSections(db, IDS.zone, serviceId);
  await asUser(db, IDS.providerUser, async () => {
    await queryRows(
      db,
      `SELECT public.provider_set_elder_care_terms('nurse'::public.provider_care_type, ARRAY['diabetes'])`,
    );
    for (const type of ["nursing_syndicate_card", "nursing_qualification"] as const) {
      await queryRows(db, `SELECT public.provider_prepare_document_upload($1,'image/jpeg',1024)`, [
        type,
      ]);
      await queryRows(db, `SELECT public.provider_finalize_document_upload($1, $2)`, [
        `${IDS.provider}/${type}.jpg`,
        type,
      ]);
    }
  });
  const submitted = await submitOnboarding(db);
  if (!submitted.ok) throw new Error(`submit failed: ${JSON.stringify(submitted.errors ?? {})}`);
  await asUser(db, IDS.adminUser, async () => {
    for (const doc of await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.provider_documents
        WHERE provider_id = $1 AND type IN ('nursing_syndicate_card', 'nursing_qualification')`,
      [IDS.provider],
    )) {
      await queryRows(
        db,
        `SELECT public.admin_review_provider_document($1, 'approved'::public.verification_status, NULL)`,
        [doc.id],
      );
    }
  });
  await approveProviderApplication(db);
  return serviceId;
}

async function replaceAvailability(rules: { weekday: number; start_time: string; end_time: string }[]) {
  await asUser(db, IDS.providerUser, async () => {
    await queryRows(
      db,
      `SELECT public.replace_provider_availability($1::uuid, $2::jsonb)`,
      [
        IDS.provider,
        JSON.stringify(
          rules.map((row) => ({
            weekday: row.weekday,
            start_time: row.start_time,
            end_time: row.end_time,
          })),
        ),
      ],
    );
  });
}

async function guestFindsOvernightElder(serviceId: string): Promise<boolean> {
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.guest_search_marketplace_providers($1::uuid, $2::uuid)
      WHERE id = $3::uuid`,
    [IDS.zone, serviceId, IDS.provider],
  );
  return rows.length === 1;
}

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("BEGIN");
}, 120_000);

afterEach(async () => {
  await db.exec("ROLLBACK");
});

describe("overnight elder guest discovery after provider hours fix", () => {
  it("lists the nurse only after cross-midnight hours are saved", async () => {
    const serviceId = await seedApprovedOvernightNurse();
    const defaultRules = defaultWorkingHours();
    await replaceAvailability(defaultRules);
    expect(await guestFindsOvernightElder(serviceId)).toBe(false);

    const fixed = addPackageWorkingHours(defaultRules, overnightElderService);
    await replaceAvailability(fixed);
    expect(await guestFindsOvernightElder(serviceId)).toBe(true);
  });
});