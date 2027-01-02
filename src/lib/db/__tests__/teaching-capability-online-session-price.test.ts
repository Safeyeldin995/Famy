import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { buildBookingQuote } from "@/lib/booking/bookingRequest";
import {
  IDS,
  asServiceRole,
  asUser,
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
  lifecycleBookingBaseDate,
} from "./booking-lifecycle.harness";
import { cairoDatePlusDays } from "./cairo-stable-booking-date";

let db: PGlite;
let setup: {
  capabilityId: string;
  serviceId: string;
  tax: { subject_code: string; curriculum_code: string; level_code: string };
};
let dayOffset = 60;

async function billingSettings(): Promise<{ platform_fee: number; vat_percent: number }> {
  const row = await queryRows<{ value: unknown }>(
    db,
    `SELECT value FROM public.settings WHERE key = 'billing' LIMIT 1`,
  );
  const raw = row[0]?.value;
  const value =
    typeof raw === "string"
      ? (JSON.parse(raw) as { platform_fee?: number; vat_percent?: number })
      : (raw as { platform_fee?: number; vat_percent?: number } | null);
  return {
    platform_fee: Number(value?.platform_fee ?? 25),
    vat_percent: Number(value?.vat_percent ?? 14),
  };
}

async function prepareOnlineTutoring(): Promise<typeof setup> {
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
     JOIN public.teaching_subject_services tss ON tss.subject_id = ts.id AND tss.service_id = $1
     CROSS JOIN public.teaching_curricula tc
     CROSS JOIN public.teaching_levels tl
     LIMIT 1`,
    [serviceId],
  );
  const tax = taxonomy[0];
  if (!tax) throw new Error("tutoring taxonomy missing");

  await asServiceRole(db, async () => {
    await db.query(`UPDATE public.services SET online_allowed = true WHERE id = $1`, [serviceId]);
    await db.query(
      `UPDATE public.categories SET online_allowed = true
       WHERE id = (SELECT category_id FROM public.services WHERE id = $1)`,
      [serviceId],
    );
    await db.query(
      `UPDATE public.profiles SET date_of_birth = DATE '1990-03-01' WHERE id = $1`,
      [IDS.customer],
    );
    await db.query(
      `UPDATE public.providers SET offering_mode = 'both', is_verified = true WHERE id = $1`,
      [IDS.provider],
    );
    await db.query(`SELECT set_config('app.provider_service_request', '1', true)`);
    await db.query(
      `INSERT INTO public.provider_services (provider_id, service_id, status)
       VALUES ($1, $2, 'pending') ON CONFLICT (provider_id, service_id) DO NOTHING`,
      [IDS.provider, serviceId],
    );
    await db.query(
      `INSERT INTO public.provider_teaching_capabilities (
         provider_id, service_id, subject_id, curriculum_id, level_id,
         session_duration_min, session_price, status, learner_audience, learner_audience_confirmed
       ) VALUES ($1, $2, $3, $4, $5, 60, 400, 'approved', 'all', true)
       ON CONFLICT (provider_id, service_id, subject_id, curriculum_id, level_id)
       DO UPDATE SET status = 'approved', session_price = 400, session_duration_min = 60`,
      [IDS.provider, serviceId, tax.subject_id, tax.curriculum_id, tax.level_id],
    );
  });

  const ps = await queryRows<{ id: string; status: string }>(
    db,
    `SELECT id, status FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
    [IDS.provider, serviceId],
  );
  if (ps[0]?.status !== "approved") {
    await asUser(db, IDS.adminUser, () =>
      db.query(`SELECT public.admin_set_provider_service_status($1, 'approved', NULL)`, [ps[0]!.id]),
    );
  }

  const capRows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.provider_teaching_capabilities
     WHERE provider_id = $1 AND service_id = $2 AND status = 'approved' LIMIT 1`,
    [IDS.provider, serviceId],
  );
  const capabilityId = capRows[0]?.id;
  if (!capabilityId) throw new Error("capability missing");
  return { capabilityId, serviceId, tax };
}

async function setCapabilityPricing(input: {
  atHome: number;
  online: number | null;
  durationMin: number;
}) {
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.provider_teaching_capabilities
       SET session_price = $2, online_session_price = $3, session_duration_min = $4
       WHERE id = $1`,
      [setup.capabilityId, input.atHome, input.online, input.durationMin],
    ),
  );
}

async function createPercentPromo(code: string, percent: number): Promise<string> {
  const rows = await asServiceRole(db, () =>
    queryRows<{ id: string }>(
      db,
      `INSERT INTO public.promo_codes (code, discount_type, discount_value, applicable_mode, is_active)
       VALUES ($1, 'percentage', $2, 'online', true) RETURNING id`,
      [code, percent],
    ),
  );
  const id = rows[0]!.id;
  await asServiceRole(db, () =>
    db.query(`INSERT INTO public.promo_code_services (promo_code_id, service_id) VALUES ($1, $2)`, [
      id,
      setup.serviceId,
    ]),
  );
  return id;
}

function slotForDuration(durationMin: number) {
  dayOffset += 1;
  const date = cairoDatePlusDays(lifecycleBookingBaseDate(), dayOffset);
  const startHour = 10;
  const totalEndMin = startHour * 60 + durationMin;
  const endHour = Math.floor(totalEndMin / 60);
  const endMinute = totalEndMin % 60;
  return {
    startAt: `${date}T${String(startHour).padStart(2, "0")}:00:00+02:00`,
    endAt: `${date}T${String(endHour).padStart(2, "0")}:${String(endMinute).padStart(2, "0")}:00+02:00`,
  };
}

async function bookOnline(promoId: string | null, durationMin: number) {
  const { startAt, endAt } = slotForDuration(durationMin);
  const result = await tryAsUser(
    db,
    IDS.customer,
    `SELECT public.create_booking(
       $1::uuid, $2::uuid, NULL,
       $3::timestamptz, $4::timestamptz, $5::uuid,
       NULL, NULL, $6::uuid, '[]'::jsonb,
       $7::uuid, $8, $9, $10, NULL, 'online'
     ) AS result`,
    [
      IDS.provider,
      setup.serviceId,
      startAt,
      endAt,
      randomUUID(),
      promoId,
      setup.capabilityId,
      setup.tax.subject_code,
      setup.tax.curriculum_code,
      setup.tax.level_code,
    ],
  );
  if (!result.ok) throw new Error(result.error);
  const bookingId = (result.rows?.[0]?.result as { booking_id: string }).booking_id;
  const booked = await queryRows<{
    price_subtotal: string;
    price_total: string;
    price_discount: string;
    carried_fees_amount: string;
    session_duration_min: number | null;
  }>(
    db,
    `SELECT price_subtotal, price_total, price_discount, carried_fees_amount, session_duration_min
     FROM public.bookings WHERE id = $1`,
    [bookingId],
  );
  const row = booked[0]!;
  return {
    ...row,
    price_subtotal: Number(row.price_subtotal),
    price_total: Number(row.price_total),
    price_discount: Number(row.price_discount),
    carried_fees_amount: Number(row.carried_fees_amount),
  };
}

function expectedTotals(
  sessionPrice: number,
  durationMin: number,
  promoDiscount: number,
  billing: { platform_fee: number; vat_percent: number },
  carriedFees: number,
) {
  const quote = buildBookingQuote({
    service: null,
    rate: 0,
    hours: 0,
    capability: { durationMin, price: sessionPrice },
    fee: billing.platform_fee,
    vatPercent: billing.vat_percent,
    requirements: [],
    requirementChoices: {},
    travelFee: 0,
    promoDiscount,
  });
  return {
    subtotal: quote.subtotal,
    total: quote.total + carriedFees,
    bookingTotal: quote.total,
  };
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
  setup = await prepareOnlineTutoring();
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

describe("create_booking online session price matches buildBookingQuote (#1093)", () => {
  it.each([
    { label: "online price null uses at-home", atHome: 400, online: null, durationMin: 60 },
    { label: "online lower than at-home", atHome: 400, online: 350, durationMin: 60 },
    { label: "online higher than at-home", atHome: 400, online: 500, durationMin: 60 },
    { label: "120 minute capability", atHome: 400, online: 320, durationMin: 120 },
  ])("$label", async ({ atHome, online, durationMin }) => {
    await setCapabilityPricing({ atHome, online, durationMin });
    const billing = await billingSettings();
    const booked = await bookOnline(null, durationMin);
    const sessionPrice = online ?? atHome;
    const expected = expectedTotals(sessionPrice, durationMin, 0, billing, booked.carried_fees_amount);
    expect(booked.price_subtotal).toBe(expected.subtotal);
    expect(booked.price_total).toBe(expected.bookingTotal);
    expect(booked.price_total + booked.carried_fees_amount).toBe(expected.total);
  });

  it("applies a percentage promo against the online session price", async () => {
    await setCapabilityPricing({ atHome: 400, online: 300, durationMin: 60 });
    const billing = await billingSettings();
    const promoId = await createPercentPromo(`ONL${dayOffset}`, 10);
    const booked = await bookOnline(promoId, 60);
    expect(booked.price_discount).toBeGreaterThan(0);
    const expected = expectedTotals(
      300,
      60,
      booked.price_discount,
      billing,
      booked.carried_fees_amount,
    );
    expect(booked.price_subtotal).toBe(300);
    expect(booked.price_total).toBe(expected.bookingTotal);
    expect(booked.price_total + booked.carried_fees_amount).toBe(expected.total);
  });
});