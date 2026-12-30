import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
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
  lifecycleBookingDates,
  queryRows,
  seedDraftProvider,
  seedLessonTeachingForService,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";
import { cairoDatePlusDays } from "./cairo-stable-booking-date";
import { readMigrationFile } from "./migration-replay.harness";

let db: PGlite;

const OVERNIGHT_ELDER_MIGRATION = "20261230100000_overnight_elder_search_next_day_availability.sql";
const ELDER_MEMBER = "00000000-0000-0000-0000-00000000e601";
const OVERNIGHT_ELDER_DETAILS = {
  caregiver_gender_preference: "female",
  tasks: ["overnight_care"],
  home_presence: "family_present",
  address_access: { landmark: "بجوار المستشفى", floor: "2", has_elevator: false },
};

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

    INSERT INTO public.family_members (
      id, customer_id, full_name, relationship, date_of_birth, is_active,
      medications, elder_mobility, allergies, medical_notes, clinical_health_consent_at
    ) VALUES (
      '${ELDER_MEMBER}', '${IDS.customer}', 'Elder Parent', 'father', DATE '1950-01-01', true,
      'Metformin 8pm', 'assisted', 'None', 'Hypertension', NOW()
    ) ON CONFLICT (id) DO NOTHING;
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

async function replaceAvailability(
  rules: { weekday: number; start_time: string; end_time: string }[],
) {
  await asUser(db, IDS.providerUser, async () => {
    await queryRows(db, `SELECT public.replace_provider_availability($1::uuid, $2::jsonb)`, [
      IDS.provider,
      JSON.stringify(
        rules.map((row) => ({
          weekday: row.weekday,
          start_time: row.start_time,
          end_time: row.end_time,
        })),
      ),
    ]);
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

async function serviceIdBySlug(slug: string): Promise<string> {
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = $1 LIMIT 1`,
    [slug],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error(`${slug} service missing`);
  return id;
}

async function overnightEligibility(serviceId: string) {
  const rows = await queryRows<{ availability_valid: boolean; is_eligible: boolean }>(
    db,
    `SELECT availability_valid, is_eligible
       FROM public.marketplace_eligibility_internal($1, $2, $3, 'in_person')`,
    [IDS.provider, serviceId, IDS.addressInZone],
  );
  return rows[0];
}

async function bookingDateOnWeekday(targetDow: number): Promise<string> {
  const { first } = lifecycleBookingDates();
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = cairoDatePlusDays(first, offset);
    const rows = await queryRows<{ dow: number }>(
      db,
      `SELECT EXTRACT(DOW FROM $1::date)::int AS dow`,
      [candidate],
    );
    if (rows[0]?.dow === targetDow) return candidate;
  }
  throw new Error(`no booking date for weekday ${targetDow}`);
}

async function tryBookOvernightElder(serviceId: string, bookingDate: string) {
  return tryAsUser(
    db,
    IDS.customer,
    `
    SELECT public.create_booking(
      p_provider_id => $1::uuid,
      p_service_id => $2::uuid,
      p_address_id => $3::uuid,
      p_start_at => (($4::date + time '18:00') AT TIME ZONE 'Africa/Cairo'),
      p_end_at => (($4::date + time '18:00') AT TIME ZONE 'Africa/Cairo') + interval '12 hours',
      p_idempotency_key => $5::uuid,
      p_family_member_id => $6::uuid,
      p_elder_care_details => $7::jsonb
    ) AS result
  `,
    [
      IDS.provider,
      serviceId,
      IDS.addressInZone,
      bookingDate,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify(OVERNIGHT_ELDER_DETAILS),
    ],
  );
}

async function tryCheckOvernightSlot(serviceId: string, bookingDate: string) {
  await db.exec("SAVEPOINT check_overnight_slot");
  try {
    await queryRows(
      db,
      `
      SELECT public.check_booking_slot(
        $1::uuid,
        t,
        t + interval '12 hours',
        NULL::uuid,
        $2::uuid
      )
      FROM (
        SELECT (($3::date + time '18:00') AT TIME ZONE 'Africa/Cairo') AS t
      ) x
    `,
      [IDS.provider, serviceId, bookingDate],
    );
    await db.exec("RELEASE SAVEPOINT check_overnight_slot");
    return { ok: true as const };
  } catch (error) {
    await db.exec("ROLLBACK TO SAVEPOINT check_overnight_slot");
    await db.exec("RELEASE SAVEPOINT check_overnight_slot");
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function fullWeekAvailability() {
  return Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    start_time: "00:00",
    end_time: "24:00",
  }));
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

describe("overnight elder search next-day availability (issue #1056)", () => {
  it("treats evening plus the next morning as eligible and bookable", async () => {
    const serviceId = await seedApprovedOvernightNurse();
    await replaceAvailability([
      { weekday: 0, start_time: "18:00", end_time: "24:00" },
      { weekday: 1, start_time: "00:00", end_time: "06:00" },
    ]);
    const elig = await overnightEligibility(serviceId);
    expect(elig?.availability_valid).toBe(true);
    expect(elig?.is_eligible).toBe(true);
    expect(await guestFindsOvernightElder(serviceId)).toBe(true);

    const sunday = await bookingDateOnWeekday(0);
    expect((await tryCheckOvernightSlot(serviceId, sunday)).ok).toBe(true);
    const booked = await tryBookOvernightElder(serviceId, sunday);
    expect(booked.ok, booked.error).toBe(true);
  });

  it("rejects evening and morning on a non-adjacent weekday in search and booking", async () => {
    const serviceId = await seedApprovedOvernightNurse();
    await replaceAvailability([
      { weekday: 0, start_time: "18:00", end_time: "24:00" },
      { weekday: 3, start_time: "00:00", end_time: "06:00" },
    ]);
    const elig = await overnightEligibility(serviceId);
    expect(elig?.availability_valid).toBe(false);
    expect(elig?.is_eligible).toBe(false);
    expect(await guestFindsOvernightElder(serviceId)).toBe(false);

    const sunday = await bookingDateOnWeekday(0);
    expect((await tryCheckOvernightSlot(serviceId, sunday)).ok).toBe(false);
    const booked = await tryBookOvernightElder(serviceId, sunday);
    expect(booked.ok).toBe(false);
    expect(booked.error).toMatch(
      /working hours|BOOKING_SLOT_UNAVAILABLE|BOOKING_PROVIDER_INELIGIBLE|23514/i,
    );
  });

  it("accepts Saturday evening followed by Sunday morning", async () => {
    const serviceId = await seedApprovedOvernightNurse();
    await replaceAvailability([
      { weekday: 6, start_time: "18:00", end_time: "24:00" },
      { weekday: 0, start_time: "00:00", end_time: "06:00" },
    ]);
    const elig = await overnightEligibility(serviceId);
    expect(elig?.availability_valid).toBe(true);
    expect(elig?.is_eligible).toBe(true);

    const saturday = await bookingDateOnWeekday(6);
    expect((await tryBookOvernightElder(serviceId, saturday)).ok).toBe(true);
  });

  it("stays eligible when only one of two evenings has the following morning", async () => {
    const serviceId = await seedApprovedOvernightNurse();
    await replaceAvailability([
      { weekday: 0, start_time: "18:00", end_time: "24:00" },
      { weekday: 1, start_time: "00:00", end_time: "06:00" },
      { weekday: 2, start_time: "18:00", end_time: "24:00" },
    ]);
    const elig = await overnightEligibility(serviceId);
    expect(elig?.availability_valid).toBe(true);
    expect(elig?.is_eligible).toBe(true);
    expect(await guestFindsOvernightElder(serviceId)).toBe(true);
  });

  it("re-applies the overnight elder search migration safely", async () => {
    const sql = readMigrationFile(OVERNIGHT_ELDER_MIGRATION);
    await db.exec(sql);
    await db.exec(sql);
    const serviceId = await seedApprovedOvernightNurse();
    await replaceAvailability([
      { weekday: 0, start_time: "18:00", end_time: "24:00" },
      { weekday: 3, start_time: "00:00", end_time: "06:00" },
    ]);
    expect((await overnightEligibility(serviceId))?.availability_valid).toBe(false);
  });
});

describe("overnight elder search patch does not change other services", () => {
  async function expectAvailabilityValid(
    serviceId: string,
    mode: "in_person" | "online",
    addressId: string | null = IDS.addressInZone,
  ) {
    const rows = await queryRows<{ availability_valid: boolean }>(
      db,
      `SELECT availability_valid FROM public.marketplace_eligibility_internal($1, $2, $3, $4)`,
      [IDS.provider, serviceId, addressId, mode],
    );
    expect(rows[0]?.availability_valid).toBe(true);
  }

  async function approveRequestedService(serviceId: string) {
    const pending = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, serviceId],
    );
    await asUser(db, IDS.adminUser, async () => {
      await queryRows(db, `SELECT public.admin_set_provider_service_status($1, 'approved', NULL)`, [
        pending[0]!.id,
      ]);
    });
  }

  it("keeps hourly elder daily assistance availability with full-week hours", async () => {
    await seedApprovedOvernightNurse();
    const dailyId = await serviceIdBySlug("elderly-daily-assistance");
    await asUser(db, IDS.providerUser, async () => {
      await queryRows(db, `SELECT public.provider_request_service($1::uuid, $2::jsonb, $3::uuid)`, [
        dailyId,
        JSON.stringify({ price_override: 300 }),
        randomUUID(),
      ]);
    });
    await approveRequestedService(dailyId);
    await replaceAvailability(await fullWeekAvailability());
    await expectAvailabilityValid(dailyId, "in_person");
  });

  it("keeps overnight babysitting availability with full-week hours", async () => {
    const seed = await seedDraftProvider(db);
    await fillOnboardingSections(db, IDS.zone, seed.serviceId);
    const submitted = await submitOnboarding(db);
    if (!submitted.ok) throw new Error(`submit failed: ${JSON.stringify(submitted.errors ?? {})}`);
    await approveProviderApplication(db);
    const overnightId = await serviceIdBySlug("overnight-babysitting");
    await asUser(db, IDS.providerUser, async () => {
      await queryRows(
        db,
        `SELECT public.provider_request_service($1::uuid, $2::jsonb, gen_random_uuid())`,
        [
          overnightId,
          JSON.stringify({ age_group_capabilities: [{ age_group_code: "preschool" }] }),
        ],
      );
    });
    await approveRequestedService(overnightId);
    await replaceAvailability(await fullWeekAvailability());
    await expectAvailabilityValid(overnightId, "in_person");
  });

  it("keeps online lessons availability with full-week hours", async () => {
    const seed = await seedDraftProvider(db);
    await fillOnboardingSections(db, IDS.zone, seed.tutoringServiceId);
    await seedLessonTeachingForService(db, seed.tutoringServiceId);
    const submitted = await submitOnboarding(db);
    if (!submitted.ok) throw new Error(`submit failed: ${JSON.stringify(submitted.errors ?? {})}`);
    await approveProviderApplication(db);
    await db.exec(`
      SELECT set_config('app.onboarding_status_transition', '1', true);
      UPDATE public.providers SET offering_mode = 'both' WHERE id = '${IDS.provider}';
      SELECT set_config('app.onboarding_status_transition', '', true);
    `);
    await replaceAvailability(await fullWeekAvailability());
    await expectAvailabilityValid(seed.tutoringServiceId, "online", null);
  });
});
