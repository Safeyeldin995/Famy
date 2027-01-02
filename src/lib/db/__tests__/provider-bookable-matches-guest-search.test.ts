import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  approveProviderApplication,
  createProviderLifecycleDb,
  fillOnboardingSections,
  IDS,
  queryRows,
  seedDraftProvider,
  seedLessonTeachingForService,
  submitOnboarding,
} from "./provider-lifecycle.harness";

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

async function bookableFlag(providerId: string) {
  const rows = await queryRows<{ ok: boolean }>(
    db,
    `SELECT public.provider_has_customer_bookable_service($1::uuid) AS ok`,
    [providerId],
  );
  return rows[0]?.ok ?? false;
}

async function inGuestSearches(providerId: string) {
  const online = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.guest_search_online_tutors(NULL) WHERE id = $1`,
    [providerId],
  );
  const marketplace = await queryRows<{ id: string }>(
    db,
    `SELECT DISTINCT g.id
     FROM public.zone_providers zp
     JOIN public.guest_search_marketplace_providers(zp.zone_id, NULL) g ON g.id = zp.provider_id
     WHERE zp.provider_id = $1`,
    [providerId],
  );
  return online.length > 0 || marketplace.length > 0;
}

it("provider_has_customer_bookable_service matches guest online and marketplace searches", async () => {
  const seed = await seedDraftProvider(db);
  await db.exec(`
    INSERT INTO public.provider_services (provider_id, service_id, status)
      VALUES ('${IDS.provider}', '${seed.tutoringServiceId}', 'pending')
      ON CONFLICT (provider_id, service_id) DO NOTHING;
    UPDATE public.providers SET offering_mode = 'online', governorate = 'giza' WHERE id = '${IDS.provider}';
  `);
  await fillOnboardingSections(db, IDS.zone, seed.tutoringServiceId);
  await seedLessonTeachingForService(db, seed.tutoringServiceId);
  await submitOnboarding(db);
  await approveProviderApplication(db);
  await db.exec(`INSERT INTO public.availability_rules(provider_id, weekday, start_time, end_time)
    SELECT '${IDS.provider}', g, '08:00', '20:00' FROM generate_series(0, 6) g;`);

  const listed = await inGuestSearches(IDS.provider);
  const bookable = await bookableFlag(IDS.provider);
  expect(bookable).toBe(listed);
});