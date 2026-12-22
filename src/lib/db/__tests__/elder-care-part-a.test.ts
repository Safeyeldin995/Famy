import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  approveProviderApplication,
  asUser,
  createProviderLifecycleDb,
  fillOnboardingSections,
  IDS,
  lifecycleBookingDates,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";

let db: PGlite;
let elderServiceId: string;

const ELDER_MEMBER = "00000000-0000-0000-0000-00000000e601";
const NON_NURSE_PROVIDER = "00000000-0000-0000-0000-00000000e111";
const NON_NURSE_USER = "00000000-0000-0000-0000-00000000e011";

const ELDER_DETAILS = {
  caregiver_gender_preference: "female",
  tasks: ["bp", "sugar"],
  home_presence: "family_present",
  address_access: { landmark: "بجوار المسجد", floor: "3", has_elevator: true },
};

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function elderServiceIdBySlug(slug: string): Promise<string> {
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = $1 LIMIT 1`,
    [slug],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error(`${slug} service missing`);
  return id;
}

const OVERNIGHT_ELDER_DETAILS = {
  caregiver_gender_preference: "female",
  tasks: ["overnight_care"],
  home_presence: "family_present",
  address_access: { landmark: "بجوار المستشفى", floor: "2", has_elevator: false },
};

async function seedVerifiedNurseProvider(
  gender: "male" | "female" = "female",
  serviceSlug: "elderly-companionship" | "elderly-overnight-assistance" = "elderly-companionship",
  packagePrice = 250,
) {
  const seed = await seedDraftProvider(db);
  elderServiceId = await elderServiceIdBySlug(serviceSlug);

  await db.exec(`
    UPDATE public.provider_services SET service_id = '${elderServiceId}', status = 'pending'
     WHERE provider_id = '${IDS.provider}' AND service_id = '${seed.serviceId}';

    INSERT INTO public.zone_services (zone_id, service_id)
    SELECT '${IDS.zone}', '${elderServiceId}'
    ON CONFLICT DO NOTHING;

    UPDATE public.providers SET hourly_rate = ${packagePrice} WHERE id = '${IDS.provider}';
    UPDATE public.provider_services SET price_override = ${packagePrice}
     WHERE provider_id = '${IDS.provider}' AND service_id = '${elderServiceId}';

    UPDATE public.provider_onboarding_details
       SET gender = '${gender}'
     WHERE provider_id = '${IDS.provider}';

    INSERT INTO public.family_members (
      id, customer_id, full_name, relationship, date_of_birth, is_active,
      medications, elder_mobility, allergies, medical_notes, clinical_health_consent_at
    ) VALUES (
      '${ELDER_MEMBER}', '${IDS.customer}', 'Elder Parent', 'father', DATE '1950-01-01', true,
      'Metformin 8pm', 'assisted', 'None', 'Hypertension', NOW()
    ) ON CONFLICT (id) DO NOTHING;
  `);

  await fillOnboardingSections(db, IDS.zone, elderServiceId);

  await asUser(db, IDS.providerUser, async () => {
    await queryRows(
      db,
      `SELECT public.provider_set_elder_care_terms('nurse'::public.provider_care_type, ARRAY['diabetes'])`,
    );
    await queryRows(
      db,
      `SELECT public.provider_prepare_document_upload('nursing_syndicate_card','image/jpeg',1024)`,
    );
    await queryRows(
      db,
      `SELECT public.provider_finalize_document_upload($1, 'nursing_syndicate_card')`,
      [`${IDS.provider}/nursing_syndicate_card.jpg`],
    );
    await queryRows(
      db,
      `SELECT public.provider_prepare_document_upload('nursing_qualification','image/jpeg',1024)`,
    );
    await queryRows(
      db,
      `SELECT public.provider_finalize_document_upload($1, 'nursing_qualification')`,
      [`${IDS.provider}/nursing_qualification.jpg`],
    );
  });

  const submitted = await submitOnboarding(db);
  if (!submitted.ok) {
    throw new Error(`submit failed: ${JSON.stringify(submitted.errors ?? {})}`);
  }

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
}

function bookElderSql(startTime = "10:00", durationHours = 2, supervision = false) {
  const supervisionArg = supervision ? `\n      p_supervision_mode => 'adult_present',` : "";
  return `
    SELECT public.create_booking(
      p_provider_id => $1::uuid,
      p_service_id => $2::uuid,
      p_address_id => $3::uuid,
      p_start_at => (($4::date + time '${startTime}') AT TIME ZONE 'Africa/Cairo'),
      p_end_at => (($4::date + time '${startTime}') AT TIME ZONE 'Africa/Cairo') + interval '${durationHours} hours',
      p_idempotency_key => $5::uuid,
      p_family_member_id => $6::uuid,${supervisionArg}
      p_elder_care_details => $7::jsonb
    ) AS result
  `;
}

beforeEach(async () => {
  await db.exec("BEGIN");
}, 120_000);

afterEach(async () => {
  await db.exec("ROLLBACK");
});

async function seedApprovedProviderWithoutElderCare() {
  const seed = await seedDraftProvider(db);
  await db.exec(`
    UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = '${IDS.provider}';
  `);
  await fillOnboardingSections(db, IDS.zone, seed.serviceId);
  await asUser(db, IDS.providerUser, async () => {
    for (const type of ["id_card_front", "id_card_back"] as const) {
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
  if (!submitted.ok) {
    throw new Error(`submit failed: ${JSON.stringify(submitted.errors ?? {})}`);
  }
  await approveProviderApplication(db);
  const elderId = await elderServiceIdBySlug("elderly-companionship");
  await db.exec(`
    INSERT INTO public.zone_services (zone_id, service_id)
    SELECT '${IDS.zone}', '${elderId}'
    ON CONFLICT DO NOTHING;
  `);
  return { seed, elderServiceId: elderId };
}

describe("elder care part A", () => {
  it("lets an approved provider add elder care after setting terms and nursing review", async () => {
    const { elderServiceId: elderId } = await seedApprovedProviderWithoutElderCare();
    elderServiceId = elderId;

    await asUser(db, IDS.providerUser, async () => {
      await queryRows(
        db,
        `SELECT public.provider_set_elder_care_terms('nurse'::public.provider_care_type, ARRAY['diabetes'])`,
      );
      await queryRows(db, `SELECT public.provider_request_service($1::uuid, $2::jsonb, $3::uuid)`, [
        elderServiceId,
        JSON.stringify({ price_override: 250 }),
        randomUUID(),
      ]);
      for (const type of ["nursing_syndicate_card", "nursing_qualification"] as const) {
        await queryRows(
          db,
          `SELECT public.provider_prepare_document_upload($1,'image/jpeg',1024)`,
          [type],
        );
        await queryRows(db, `SELECT public.provider_finalize_document_upload($1, $2)`, [
          `${IDS.provider}/${type}.jpg`,
          type,
        ]);
      }
    });

    const beforeNursing = await queryRows<{ verified: boolean }>(
      db,
      `SELECT public.provider_elder_care_nurse_verified($1::uuid) AS verified`,
      [IDS.provider],
    );
    expect(beforeNursing[0]?.verified).toBe(false);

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

    const afterNursing = await queryRows<{ verified: boolean }>(
      db,
      `SELECT public.provider_elder_care_nurse_verified($1::uuid) AS verified`,
      [IDS.provider],
    );
    expect(afterNursing[0]?.verified).toBe(true);

    const ps = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.provider_services
        WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, elderServiceId],
    );
    expect(ps[0]?.id).toBeTruthy();
    await asUser(db, IDS.adminUser, async () => {
      await queryRows(db, `SELECT public.admin_set_provider_service_status($1, 'approved', NULL)`, [
        ps[0]!.id,
      ]);
    });
    const status = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.provider_services WHERE id = $1`,
      [ps[0]!.id],
    );
    expect(status[0]?.status).toBe("approved");
  });

  it("refuses a non-nurse companion while companions are disabled", async () => {
    await seedDraftProvider(db);
    // Companions are on after the #894 enable migration; this case needs the flag off.
    await db.exec(
      `UPDATE public.settings SET value = 'false'::jsonb WHERE key = 'elder_care_allow_companions'`,
    );
    const bad = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_elder_care_terms('companion'::public.provider_care_type, '{}')`,
    );
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/ELDER_CARE_COMPANION_DISABLED|companion/i);
  });

  it("refuses booking when nurse credentials are not approved", async () => {
    await seedVerifiedNurseProvider("male");
    await asUser(db, IDS.adminUser, async () => {
      const docs = await queryRows<{ id: string }>(
        db,
        `SELECT id FROM public.provider_documents
          WHERE provider_id = $1 AND type = 'nursing_syndicate_card' LIMIT 1`,
        [IDS.provider],
      );
      await queryRows(
        db,
        `SELECT public.admin_review_provider_document($1, 'rejected'::public.verification_status, 'test reset')`,
        [docs[0]!.id],
      );
    });
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(db, IDS.customer, bookElderSql(), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify({ ...ELDER_DETAILS, caregiver_gender_preference: "male" }),
    ]);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/BOOKING_PROVIDER_INELIGIBLE|cannot offer elder care/i);
  });

  it("refuses missing elder care details", async () => {
    await seedVerifiedNurseProvider("female");
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(db, IDS.customer, bookElderSql(), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      null,
    ]);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Elder care details are required/i);
  });

  it("refuses caregiver gender mismatch", async () => {
    await seedVerifiedNurseProvider("male");
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(db, IDS.customer, bookElderSql(), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify({ ...ELDER_DETAILS, caregiver_gender_preference: "female" }),
    ]);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/gender does not match/i);
  });

  it("books a verified nurse when the case needs nursing (#894 B)", async () => {
    await seedVerifiedNurseProvider("female");
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(db, IDS.customer, bookElderSql(), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify({ ...ELDER_DETAILS, needs_nursing: true }),
    ]);
    expect(res.ok, res.error).toBe(true);
    const bookingId = (res.rows?.[0]?.result as { booking_id: string }).booking_id;
    const rows = await queryRows<{ needs_nursing: boolean | null }>(
      db,
      `SELECT needs_nursing FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(rows[0]?.needs_nursing).toBe(true);
  });

  it("books elder care without supervision_mode", async () => {
    await seedVerifiedNurseProvider("female");
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(db, IDS.customer, bookElderSql("10:00", 4), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify(ELDER_DETAILS),
    ]);
    expect(res.ok, res.error).toBe(true);
  });

  it("books elder care and hides health data from provider until confirmed", async () => {
    await seedVerifiedNurseProvider("female");
    const { first } = lifecycleBookingDates();
    const rows = await asUser(db, IDS.customer, async () =>
      queryRows<{ result: { booking_id: string } }>(db, bookElderSql("10:00", 4), [
        IDS.provider,
        elderServiceId,
        IDS.addressInZone,
        first,
        randomUUID(),
        ELDER_MEMBER,
        JSON.stringify(ELDER_DETAILS),
      ]),
    );
    const bookingId = rows[0]?.result?.booking_id;
    expect(bookingId).toBeTruthy();

    const stored = await queryRows<{
      caregiver_gender_preference: string;
      elder_care_details: Record<string, unknown>;
    }>(
      db,
      `SELECT caregiver_gender_preference, elder_care_details
         FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(stored[0]?.caregiver_gender_preference).toBe("female");
    expect(stored[0]?.elder_care_details?.home_presence).toBe("family_present");

    const blocked = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT medications FROM public.booking_elders WHERE booking_id = $1`,
      [bookingId],
    );
    expect(blocked.ok).toBe(true);
    expect(blocked.rows?.length).toBe(0);

    await db.exec(`UPDATE public.bookings SET status = 'confirmed' WHERE id = '${bookingId}'`);

    const allowed = await asUser(db, IDS.providerUser, async () =>
      queryRows<{ medications: string }>(
        db,
        `SELECT medications FROM public.booking_elders WHERE booking_id = $1`,
        [bookingId],
      ),
    );
    expect(allowed[0]?.medications).toContain("Metformin");
  });

  it("validates visit report vitals ranges", async () => {
    await seedVerifiedNurseProvider("female");
    const { first } = lifecycleBookingDates();
    const book = await asUser(db, IDS.customer, async () =>
      queryRows<{ result: { booking_id: string } }>(db, bookElderSql(), [
        IDS.provider,
        elderServiceId,
        IDS.addressInZone,
        first,
        randomUUID(),
        ELDER_MEMBER,
        JSON.stringify(ELDER_DETAILS),
      ]),
    );
    const bookingId = book[0]!.result.booking_id;
    await db.exec(`UPDATE public.bookings SET status = 'in_progress' WHERE id = '${bookingId}'`);

    const bad = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.submit_elder_visit_report(
        $1::uuid, 400::smallint, 50::smallint, NULL::numeric, NULL::numeric, NULL::smallint,
        '[]'::jsonb, NULL::text, 'stable'::text, NULL::text)`,
      [bookingId],
    );
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/elder_visit_reports|range|CHECK|violates/i);

    const good = await asUser(db, IDS.providerUser, async () =>
      queryRows<{ id: string }>(
        db,
        `SELECT public.submit_elder_visit_report(
          $1::uuid, 120::smallint, 80::smallint, NULL::numeric, NULL::numeric, 72::smallint,
          '[]'::jsonb, NULL::text, 'stable'::text, 'ok'::text) AS id`,
        [bookingId],
      ),
    );
    expect(good[0]?.id).toBeTruthy();

    const familyRead = await asUser(db, IDS.customer, async () =>
      queryRows<{ report: Record<string, unknown> }>(
        db,
        `SELECT public.get_elder_visit_report($1) AS report`,
        [bookingId],
      ),
    );
    expect(familyRead[0]?.report?.general_condition).toBe("stable");
  });

  it("keeps babysitting booking behavior unchanged", async () => {
    const seed = await seedDraftProvider(db);
    await fillOnboardingSections(db, IDS.zone, seed.serviceId);
    await submitOnboarding(db);
    await approveProviderApplication(db);
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(
      db,
      IDS.customer,
      `
      SELECT public.create_booking(
        p_provider_id => $1::uuid,
        p_service_id => $2::uuid,
        p_address_id => $3::uuid,
        p_start_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo'),
        p_end_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo') + interval '2 hours',
        p_idempotency_key => $5::uuid,
        p_supervision_mode => 'adult_present',
        p_children => $6::uuid[],
        p_babysitting_details => NULL::jsonb
      ) AS result
    `,
      [
        IDS.provider,
        seed.serviceId,
        IDS.addressInZone,
        first,
        randomUUID(),
        `{${IDS.childMember}}`,
      ],
    );
    expect(res.ok, res.error).toBe(true);
  });

  it("discovers overnight elder care when cross-midnight availability is valid", async () => {
    await seedVerifiedNurseProvider("female", "elderly-overnight-assistance", 1200);
    const rows = await queryRows<{ availability_valid: boolean; is_eligible: boolean }>(
      db,
      `SELECT availability_valid, is_eligible
         FROM public.marketplace_eligibility_internal($1, $2, $3, 'in_person')`,
      [IDS.provider, elderServiceId, IDS.addressInZone],
    );
    expect(rows[0]?.availability_valid, JSON.stringify(rows[0])).toBe(true);
    expect(rows[0]?.is_eligible, JSON.stringify(rows[0])).toBe(true);

    const search = await asUser(db, IDS.customer, async () =>
      queryRows<{ id: string }>(
        db,
        `SELECT id FROM public.search_marketplace_providers($1, $2, 'in_person', 'female')
          WHERE id = $3`,
        [elderServiceId, IDS.addressInZone, IDS.provider],
      ),
    );
    expect(search.length).toBe(1);
  });

  it("exposes licensed nurse terms to customers and lists verified nurses in search", async () => {
    await seedVerifiedNurseProvider("female", "elderly-companionship", 250);
    const terms = await asUser(db, IDS.customer, async () =>
      queryRows<{ provider_id: string; licensed: boolean; care_type: string }>(
        db,
        `SELECT provider_id, licensed, care_type::text
           FROM public.elder_care_provider_terms(ARRAY[$1::uuid])`,
        [IDS.provider],
      ),
    );
    expect(terms.length).toBe(1);
    expect(terms[0]?.licensed).toBe(true);
    expect(terms[0]?.care_type).toBe("nurse");

    const search = await asUser(db, IDS.customer, async () =>
      queryRows<{ id: string }>(
        db,
        `SELECT id FROM public.search_marketplace_providers($1, $2, 'in_person')
          WHERE id = $3`,
        [elderServiceId, IDS.addressInZone, IDS.provider],
      ),
    );
    expect(search.length).toBe(1);
  });

  it("refuses overnight elder care during a provider vacation", async () => {
    await seedVerifiedNurseProvider("female", "elderly-overnight-assistance", 1200);
    const { first } = lifecycleBookingDates();
    await db.exec(`
      INSERT INTO public.provider_vacations (provider_id, start_date, end_date)
      VALUES ('${IDS.provider}', '${first}'::date, '${first}'::date);
    `);
    const res = await tryAsUser(db, IDS.customer, bookElderSql("18:00", 12), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify(OVERNIGHT_ELDER_DETAILS),
    ]);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/unavailable on this date|BOOKING_SLOT_UNAVAILABLE/i);
  });

  it("books the 12-hour overnight elder package across Cairo midnight", async () => {
    await seedVerifiedNurseProvider("female", "elderly-overnight-assistance", 1200);
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(db, IDS.customer, bookElderSql("18:00", 12), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify(OVERNIGHT_ELDER_DETAILS),
    ]);
    expect(res.ok, res.error).toBe(true);
    const bookingId = (res.rows?.[0] as { result?: { booking_id?: string } } | undefined)?.result
      ?.booking_id;
    expect(bookingId).toBeTruthy();
    const span = await queryRows<{ hours: string }>(
      db,
      `SELECT EXTRACT(EPOCH FROM (end_at - start_at)) / 3600.0 AS hours
         FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(Number(span[0]?.hours)).toBe(12);
  });

  it("can re-apply the elder care migration", async () => {
    const sql = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261206130000_elder_care_part_a.sql"),
      "utf8",
    );
    await db.exec(sql);
    await db.exec(sql);
    await seedVerifiedNurseProvider("female");
    const { first } = lifecycleBookingDates();
    const res = await tryAsUser(db, IDS.customer, bookElderSql(), [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify(ELDER_DETAILS),
    ]);
    expect(res.ok, res.error).toBe(true);
  });
});
