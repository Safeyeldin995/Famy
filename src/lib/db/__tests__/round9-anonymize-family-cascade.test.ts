import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  approveProviderApplication,
  asServiceRole,
  asUser,
  createProviderLifecycleDb,
  fillOnboardingSections,
  HOURLY_CREATE_BOOKING_SQL,
  IDS,
  lifecycleBookingDates,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
} from "./provider-lifecycle.harness";

// Round 9: account deletion (anonymize_account) must work for a customer with
// a babysitting booking (child family member), an elder-care booking (elder
// family member), saved addresses and a booking that is still open for the
// address guard. Deleting family members sets bookings.family_member_id to
// NULL; trg_closed_beta_booking_gate used to refuse that for babysitting.

let db: PGlite;

const ELDER_MEMBER = "00000000-0000-0000-0000-00000000e9a1";
const EXTRA_ADDRESS = "00000000-0000-0000-0000-00000000e9b1";

const ELDER_DETAILS = {
  caregiver_gender_preference: "female",
  tasks: ["bp", "sugar"],
  home_presence: "family_present",
  address_access: { landmark: "بجوار المسجد", floor: "3", has_elevator: true },
};

const BOOK_ELDER_SQL = `
  SELECT public.create_booking(
    p_provider_id => $1::uuid,
    p_service_id => $2::uuid,
    p_address_id => $3::uuid,
    p_start_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo'),
    p_end_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo') + interval '2 hours',
    p_idempotency_key => $5::uuid,
    p_family_member_id => $6::uuid,
    p_elder_care_details => $7::jsonb
  ) AS result
`;

let babysittingBooking: string;
let elderBooking: string;

/** Approved provider offering babysitting and (nurse-verified) elder care. */
async function seedProviderWithBabysittingAndElderCare(): Promise<{
  babysittingServiceId: string;
  elderServiceId: string;
}> {
  const seed = await seedDraftProvider(db);
  await db.exec(
    `UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = '${IDS.provider}';`,
  );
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
  if (!submitted.ok) throw new Error(`submit failed: ${JSON.stringify(submitted.errors ?? {})}`);
  await approveProviderApplication(db);

  const elderRows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = 'elderly-companionship' LIMIT 1`,
  );
  const elderServiceId = elderRows[0]!.id;
  await db.exec(`
    INSERT INTO public.zone_services (zone_id, service_id)
    VALUES ('${IDS.zone}', '${elderServiceId}') ON CONFLICT DO NOTHING;
  `);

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
      await queryRows(db, `SELECT public.provider_prepare_document_upload($1,'image/jpeg',1024)`, [
        type,
      ]);
      await queryRows(db, `SELECT public.provider_finalize_document_upload($1, $2)`, [
        `${IDS.provider}/${type}.jpg`,
        type,
      ]);
    }
  });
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
    const ps = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, elderServiceId],
    );
    await queryRows(db, `SELECT public.admin_set_provider_service_status($1, 'approved', NULL)`, [
      ps[0]!.id,
    ]);
  });
  return { babysittingServiceId: seed.serviceId, elderServiceId };
}

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  // The provider-lifecycle helpers use savepoints inside one outer transaction.
  await db.exec("BEGIN");
  const { babysittingServiceId, elderServiceId } = await seedProviderWithBabysittingAndElderCare();

  await db.exec(`
    INSERT INTO public.family_members (
      id, customer_id, full_name, relationship, date_of_birth, is_active,
      medications, elder_mobility, allergies, medical_notes, clinical_health_consent_at
    ) VALUES (
      '${ELDER_MEMBER}', '${IDS.customer}', 'Elder Parent', 'father', DATE '1950-01-01', true,
      'Metformin 8pm', 'assisted', 'None', 'Hypertension', NOW()
    ) ON CONFLICT (id) DO NOTHING;
  `);

  const dates = lifecycleBookingDates();
  const baby = await asUser(db, IDS.customer, () =>
    queryRows<{ result: { booking_id: string } }>(db, HOURLY_CREATE_BOOKING_SQL, [
      IDS.provider,
      babysittingServiceId,
      IDS.addressInZone,
      dates.first,
      IDS.childMember,
    ]),
  );
  babysittingBooking = baby[0]!.result.booking_id;

  const elder = await asUser(db, IDS.customer, () =>
    queryRows<{ result: { booking_id: string } }>(db, BOOK_ELDER_SQL, [
      IDS.provider,
      elderServiceId,
      IDS.addressInZone,
      dates.second,
      randomUUID(),
      ELDER_MEMBER,
      JSON.stringify(ELDER_DETAILS),
    ]),
  );
  elderBooking = elder[0]!.result.booking_id;

  await asUser(db, IDS.customer, () =>
    db.query(
      `INSERT INTO public.addresses (id, user_id, label, line1, city, lat, lng, is_default)
       VALUES ($1, $2, 'work', 'Second address', 'Cairo', 30.05, 31.25, false)`,
      [EXTRA_ADDRESS, IDS.customer],
    ),
  );
}, 180_000);

afterAll(async () => {
  await db?.exec("ROLLBACK");
  await db?.close();
});

async function anonymize(): Promise<{ ok: boolean; error?: string }> {
  try {
    await asServiceRole(db, () =>
      db.query(`SELECT public.anonymize_account($1::uuid, true)`, [IDS.customer]),
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

describe("anonymize_account with babysitting, elder care and addresses", () => {
  it("fixture links both bookings to a family member", async () => {
    const rows = await queryRows<{ id: string; family_member_id: string }>(
      db,
      `SELECT id, family_member_id FROM public.bookings WHERE id IN ($1, $2) ORDER BY id`,
      [babysittingBooking, elderBooking],
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.family_member_id]));
    expect(byId[babysittingBooking]).toBe(IDS.childMember);
    expect(byId[elderBooking]).toBe(ELDER_MEMBER);
  });

  it("is still refused while a booking is active (existing rule), changing nothing", async () => {
    const result = await anonymize();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/account_deletion_blocked/);
    const members = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.family_members WHERE customer_id = $1`,
      [IDS.customer],
    );
    expect(members[0]?.n).toBe(2);
  });

  it("deletes family members and addresses and keeps the bookings and their snapshots", async () => {
    // Babysitting finished; elder care ended as a provider no-show, which the
    // address guard still treats as open but account deletion allows.
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET status = 'completed', completed_at = now() WHERE id = $1`,
        [babysittingBooking],
      ),
    );
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET status = 'no_show', no_show_party = 'provider' WHERE id = $1`,
        [elderBooking],
      ),
    );

    const result = await anonymize();
    expect(result.ok, result.error).toBe(true);

    const counts = await queryRows<{ members: number; addresses: number; deleted: boolean }>(
      db,
      `SELECT
         (SELECT count(*)::int FROM public.family_members WHERE customer_id = $1) AS members,
         (SELECT count(*)::int FROM public.addresses WHERE user_id = $1) AS addresses,
         (SELECT deleted_at IS NOT NULL FROM public.profiles WHERE id = $1) AS deleted`,
      [IDS.customer],
    );
    expect(counts[0]).toEqual({ members: 0, addresses: 0, deleted: true });

    const bookings = await queryRows<{
      id: string;
      status: string;
      family_member_id: string | null;
      address_id: string | null;
    }>(
      db,
      `SELECT id, status::text AS status, family_member_id, address_id
       FROM public.bookings WHERE id IN ($1, $2)`,
      [babysittingBooking, elderBooking],
    );
    const byId = Object.fromEntries(bookings.map((b) => [b.id, b]));
    expect(byId[babysittingBooking]).toMatchObject({
      status: "completed",
      family_member_id: null,
      address_id: null,
    });
    expect(byId[elderBooking]).toMatchObject({
      status: "no_show",
      family_member_id: null,
      address_id: null,
    });

    // Snapshots stay (scrubbed by anonymize), now detached from the deleted rows.
    const snapshots = await queryRows<{ booking_id: string; family_member_id: string | null }>(
      db,
      `SELECT booking_id, family_member_id FROM public.booking_family_member_snapshots
       WHERE booking_id IN ($1, $2)`,
      [babysittingBooking, elderBooking],
    );
    expect(snapshots.length).toBeGreaterThan(0);
    expect(snapshots.every((s) => s.family_member_id === null)).toBe(true);

    const elders = await queryRows<{ family_member_id: string | null }>(
      db,
      `SELECT family_member_id FROM public.booking_elders WHERE booking_id = $1`,
      [elderBooking],
    );
    expect(elders).toHaveLength(1);
    expect(elders[0]?.family_member_id).toBeNull();

    // The elder booking keeps its tasks; the landmark and floor are address details.
    const details = await queryRows<{ d: Record<string, unknown> }>(
      db,
      `SELECT elder_care_details AS d FROM public.bookings WHERE id = $1`,
      [elderBooking],
    );
    expect(details[0]?.d).toMatchObject({ tasks: ["bp", "sugar"], address_access: null });

    const locations = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.booking_locations
       WHERE booking_id IN ($1, $2) AND address_id IS NULL`,
      [babysittingBooking, elderBooking],
    );
    expect(locations[0]?.n).toBe(2);
  });
});
