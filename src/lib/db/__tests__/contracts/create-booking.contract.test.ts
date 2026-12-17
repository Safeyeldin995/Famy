/**
 * Contract: tg_validate_booking_service (BEFORE INSERT on bookings, reached through create_booking).
 * Latest definition: 20261217200000_cert_badge_and_commission_required.sql.
 *
 * Rule inventory (rule -> test name below):
 *  R38 commission snapshot (percent, amount, net) is stored ..... "rule: commission snapshot is stored and consistent"
 *  R40 missing commission setting refuses the booking ........... "rule: a missing commission setting refuses the booking"
 *  R41 invalid commission setting refuses the booking ........... "rule: an invalid commission setting refuses the booking"
 *
 * The full create_booking rule inventory (R1-R39) lives on the SQL contracts branch
 * (claude/sql-contracts-*); R40/R41 are added to it when both land.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asServiceRole, createBookingLifecycleDb, queryRows, seedLifecycleBooking } from "../booking-lifecycle.harness";

let db: PGlite;
let original: string;

async function setBilling(sql: string) {
  await asServiceRole(db, async () => {
    await db.exec(`UPDATE public.settings SET value = ${sql} WHERE key = 'billing';`);
  });
}

async function bookingsCount(): Promise<number> {
  const rows = await queryRows<{ n: number }>(db, `SELECT count(*)::int AS n FROM public.bookings`);
  return rows[0]?.n ?? 0;
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  const rows = await queryRows<{ v: string }>(db, `SELECT value::text AS v FROM public.settings WHERE key = 'billing'`);
  original = rows[0]!.v;
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("create_booking / tg_validate_booking_service commission contract", () => {
  it("rule: a missing commission setting refuses the booking", async () => {
    await setBilling(`value - 'commission_percent' - 'commission_percent_online'`);
    const before = await bookingsCount();
    await expect(seedLifecycleBooking(db)).rejects.toThrow(/BOOKING_COMMISSION_SETTING_INVALID/);
    expect(await bookingsCount()).toBe(before);
    await setBilling(`'${original}'::jsonb`);
  });

  it("rule: an invalid commission setting refuses the booking", async () => {
    // The settings guard already refuses text, negative and over-50 values; JSON null is the
    // invalid value it lets through, so the booking trigger must refuse it.
    for (const bad of [`'null'`]) {
      await setBilling(`jsonb_set(value, '{commission_percent}', ${bad}::jsonb)`);
      await expect(seedLifecycleBooking(db), `commission ${bad}`).rejects.toThrow(/BOOKING_COMMISSION_SETTING_INVALID/);
    }
    await setBilling(`'${original}'::jsonb`);
  });

  it("rule: commission snapshot is stored and consistent", async () => {
    await setBilling(`jsonb_set(value, '{commission_percent}', '15'::jsonb)`);
    const { bookingId } = await seedLifecycleBooking(db);
    const rows = await queryRows<{ pct: string; amt: string; net: string; ok: boolean }>(
      db,
      `SELECT price_commission_percent::text AS pct, price_commission_amount::text AS amt,
              price_provider_net::text AS net,
              price_provider_net = price_subtotal + price_extras_total + price_travel_fee - price_commission_amount AS ok
       FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(Number(rows[0]?.pct)).toBe(15);
    expect(rows[0]?.amt).not.toBeNull();
    expect(rows[0]?.net).not.toBeNull();
    expect(rows[0]?.ok).toBe(true);
  });
});
