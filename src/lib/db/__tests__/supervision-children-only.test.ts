import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  IDS,
  asServiceRole,
  asUser,
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
  LIFECYCLE_SLOT_END,
  LIFECYCLE_SLOT_START,
  lifecycleBookingBaseDate,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { cairoDatePlusDays } from "./cairo-stable-booking-date";

// CTO decision (1 Dec 2026): «مين هيكون موجود مع الطفل؟» is for children only. An adult
// booking a lesson at home for themself (or for an adult relative) is not asked; a family
// member under 18 on the booking date still is, and babysitting always is. Online is unchanged
// (online-under12-parent-supervision.test.ts keeps covering it).
const ADULT_MEMBER_ID = "00000000-0000-0000-0000-000000000622";
const TURNS_18_MEMBER_ID = "00000000-0000-0000-0000-000000000623";

async function prepareTutoring(
  db: PGlite,
  startAt: string,
  endAt: string,
  providerId: string = IDS.provider,
): Promise<{
  capabilityId: string;
  serviceId: string;
  tax: { subject_code: string; curriculum_code: string; level_code: string };
}> {
  const serviceRows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = 'school-subject-tutoring' LIMIT 1`,
  );
  const serviceId = serviceRows[0]?.id;
  if (!serviceId) throw new Error("school-subject-tutoring service missing");

  const taxonomy = await queryRows<{
    subject_id: string;
    curriculum_id: string;
    level_id: string;
    subject_code: string;
    curriculum_code: string;
    level_code: string;
  }>(
    db,
    `SELECT ts.id AS subject_id, tc.id AS curriculum_id, tl.id AS level_id,
            ts.code AS subject_code, tc.code AS curriculum_code, tl.code AS level_code
     FROM public.teaching_subjects ts
     JOIN public.teaching_subject_services tss
       ON tss.subject_id = ts.id AND tss.service_id = $1
     CROSS JOIN public.teaching_curricula tc
     CROSS JOIN public.teaching_levels tl
     LIMIT 1`,
    [serviceId],
  );
  const tax = taxonomy[0];
  if (!tax) throw new Error("tutoring taxonomy missing");

  await asServiceRole(db, async () => {
    await db.query(
      `INSERT INTO public.family_members (
         id, customer_id, full_name, relationship, date_of_birth, is_active
       ) VALUES ($1, $2, 'Adult Learner', 'spouse', DATE '1990-06-01', true)
       ON CONFLICT (id) DO UPDATE SET date_of_birth = EXCLUDED.date_of_birth`,
      [ADULT_MEMBER_ID, IDS.customer],
    );
    await db.query(
      `UPDATE public.providers
       SET offering_mode = 'both', is_verified = true
       WHERE id = $1`,
      [providerId],
    );
    await db.query(
      `INSERT INTO public.provider_teaching_capabilities (
         provider_id, service_id, subject_id, curriculum_id, level_id,
         session_duration_min, session_price, status
       ) VALUES ($1, $2, $3, $4, $5, 120, 400, 'approved')
       ON CONFLICT (provider_id, service_id, subject_id, curriculum_id, level_id)
       DO UPDATE SET status = 'approved'`,
      [providerId, serviceId, tax.subject_id, tax.curriculum_id, tax.level_id],
    );
    await db.query(
      `INSERT INTO public.zone_services (zone_id, service_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [IDS.zone, serviceId],
    );
    await db.query(`SELECT set_config('app.provider_service_request', '1', true)`);
    await db.query(
      `INSERT INTO public.provider_services (provider_id, service_id, status)
       VALUES ($1, $2, 'pending')
       ON CONFLICT (provider_id, service_id) DO NOTHING`,
      [providerId, serviceId],
    );
  });

  const psRows = await queryRows<{ id: string; status: string }>(
    db,
    `SELECT id, status FROM public.provider_services
     WHERE provider_id = $1 AND service_id = $2 LIMIT 1`,
    [providerId, serviceId],
  );
  const psId = psRows[0]?.id;
  if (!psId) throw new Error("provider service row missing");
  if (psRows[0]?.status !== "approved") {
    await asUser(db, IDS.adminUser, () =>
      db.query(`SELECT public.admin_set_provider_service_status($1, 'approved', NULL)`, [psId]),
    );
  }

  const capRows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.provider_teaching_capabilities
     WHERE provider_id = $1 AND service_id = $2 AND status = 'approved'
     LIMIT 1`,
    [providerId, serviceId],
  );
  const capabilityId = capRows[0]?.id;
  if (!capabilityId) throw new Error("teaching capability missing");

  return { capabilityId, serviceId, tax };
}

let db: PGlite;
let setup: Awaited<ReturnType<typeof prepareTutoring>>;
let dayOffset = 70;

function nextSlot() {
  dayOffset += 1;
  const slotDate = cairoDatePlusDays(lifecycleBookingBaseDate(), dayOffset);
  return {
    slotDate,
    startAt: `${slotDate}T${LIFECYCLE_SLOT_START}:00+02:00`,
    endAt: `${slotDate}T${LIFECYCLE_SLOT_END}:00+02:00`,
  };
}

async function bookAtHome(
  familyMemberId: string | null,
  supervisionMode: string | null,
  slot = nextSlot(),
) {
  return tryAsUser(
    db,
    IDS.customer,
    `SELECT public.create_booking(
       $1::uuid, $2::uuid, $3::uuid,
       $4::timestamptz, $5::timestamptz, $6::uuid,
       $7::uuid, NULL, NULL, '[]'::jsonb,
       $8::uuid, $9, $10, $11, $12, 'in_person'
     ) AS result`,
    [
      IDS.provider,
      setup.serviceId,
      IDS.address,
      slot.startAt,
      slot.endAt,
      randomUUID(),
      familyMemberId,
      setup.capabilityId,
      setup.tax.subject_code,
      setup.tax.curriculum_code,
      setup.tax.level_code,
      supervisionMode,
    ],
  );
}

function bookingId(res: Awaited<ReturnType<typeof bookAtHome>>) {
  return (res.rows?.[0]?.result as { booking_id?: string } | undefined)?.booking_id;
}

async function storedSupervision(id: string) {
  const rows = await asServiceRole(db, () =>
    queryRows<{ supervision_mode: string | null }>(
      db,
      `SELECT supervision_mode FROM public.bookings WHERE id = $1`,
      [id],
    ),
  );
  return rows[0]?.supervision_mode ?? null;
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db, { status: "pending" });
  const { startAt, endAt } = nextSlot();
  setup = await prepareTutoring(db, startAt, endAt);
}, 180_000);

afterAll(async () => db?.close());

describe("at-home lessons: supervision is for children only", () => {
  it("books an adult's own lesson at home with no supervision", async () => {
    const res = await bookAtHome(null, null);
    expect(res.error).toBeUndefined();
    const id = bookingId(res);
    expect(id).toBeTruthy();
    expect(await storedSupervision(id!)).toBeNull();
  });

  it("books for an adult relative with no supervision", async () => {
    const res = await bookAtHome(ADULT_MEMBER_ID, null);
    expect(res.error).toBeUndefined();
    expect(bookingId(res)).toBeTruthy();
  });

  it("still requires supervision for a child at home, and stores the choice", async () => {
    // IDS.childMember was born in 2020 and belongs to IDS.customer.
    const missing = await bookAtHome(IDS.childMember, null);
    expect(missing.error).toMatch(/BOOKING_SUPERVISION_REQUIRED/);
    const ok = await bookAtHome(IDS.childMember, "adult_present");
    expect(ok.error).toBeUndefined();
    expect(await storedSupervision(bookingId(ok)!)).toBe("adult_present");
  });

  it("uses the age on the booking date, in Cairo", async () => {
    const slot = nextSlot();
    const eighteenOn = (date: string, days: number) => {
      const d = new Date(`${date}T12:00:00Z`);
      d.setUTCFullYear(d.getUTCFullYear() - 18);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };
    // Turns 18 the day after the lesson: still a child on the booking date.
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.family_members (id, customer_id, full_name, relationship, date_of_birth, is_active)
         VALUES ($1, $2, 'Almost 18', 'son', $3::date, true)
         ON CONFLICT (id) DO UPDATE SET date_of_birth = EXCLUDED.date_of_birth`,
        [TURNS_18_MEMBER_ID, IDS.customer, eighteenOn(slot.slotDate, 1)],
      ),
    );
    const child = await bookAtHome(TURNS_18_MEMBER_ID, null, slot);
    expect(child.error).toMatch(/BOOKING_SUPERVISION_REQUIRED/);
    // Turns 18 on the lesson day: an adult on the booking date.
    await asServiceRole(db, () =>
      db.query(`UPDATE public.family_members SET date_of_birth = $2::date WHERE id = $1`, [
        TURNS_18_MEMBER_ID,
        eighteenOn(slot.slotDate, 0),
      ]),
    );
    const adult = await bookAtHome(TURNS_18_MEMBER_ID, null, slot);
    expect(adult.error).toBeUndefined();
  });

  it("treats someone else's family member as a child (and the booking is refused)", async () => {
    const res = await bookAtHome("00000000-0000-0000-0000-000000000699", null);
    expect(res.error).toMatch(/BOOKING_SUPERVISION_REQUIRED/);
  });

  it("keeps babysitting supervision required", async () => {
    const service = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.services WHERE slug = 'hourly-babysitting' LIMIT 1",
    );
    const slot = nextSlot();
    const res = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.create_booking(
         $1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, $6::uuid,
         $7::uuid, NULL, NULL, '[]'::jsonb, NULL, NULL, NULL, NULL, NULL, 'in_person'
       )`,
      [
        IDS.provider,
        service[0]!.id,
        IDS.address,
        slot.startAt,
        slot.endAt,
        randomUUID(),
        IDS.childMember,
      ],
    );
    expect(res.error).toMatch(/BOOKING_SUPERVISION_REQUIRED/);
  });
});
