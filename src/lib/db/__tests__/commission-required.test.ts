/**
 * Commission is required (20261217200000_cert_badge_and_commission_required.sql).
 * Temporary home: these cases move into contracts/create-booking.contract.test.ts once PR #925 lands.
 *
 *  - tg_validate_booking_service refuses a booking when settings.billing has no valid commission
 *    (BOOKING_COMMISSION_SETTING_INVALID), and stores the snapshot when it has one.
 *  - tg_validate_billing_settings refuses a missing, null, text, negative or over-50 commission
 *    (BILLING_INVALID_COMMISSION, Arabic message), so the admin cannot save a setting that would
 *    stop bookings.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createBookingLifecycleDb, queryRows, seedLifecycleBooking } from "./booking-lifecycle.harness";

let db: PGlite;
let original: string;

/** Writes billing past the settings guard, to reach states older data or a bad write could leave. */
async function forceBilling(sql: string) {
  await db.exec(`
    SET session_replication_role = replica;
    UPDATE public.settings SET value = ${sql} WHERE key = 'billing';
    SET session_replication_role = origin;
  `);
}

async function tryBilling(sql: string): Promise<string | undefined> {
  try {
    await db.exec(`UPDATE public.settings SET value = ${sql} WHERE key = 'billing';`);
    return undefined;
  } catch (e) {
    return (e as Error).message;
  }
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

describe("replayed DBs carry the Production commission", () => {
  it("billing has commission 15 and online 10", async () => {
    const rows = await queryRows<{ c: string; o: string }>(
      db,
      `SELECT value->>'commission_percent' AS c, value->>'commission_percent_online' AS o FROM public.settings WHERE key = 'billing'`,
    );
    expect(rows[0]).toEqual({ c: "15", o: "10" });
  });
});

describe("bookings require the commission setting", () => {
  it("a missing commission setting refuses the booking", async () => {
    await forceBilling(`value - 'commission_percent' - 'commission_percent_online'`);
    const before = await bookingsCount();
    await expect(seedLifecycleBooking(db)).rejects.toThrow(/BOOKING_COMMISSION_SETTING_INVALID/);
    expect(await bookingsCount()).toBe(before);
    await forceBilling(`'${original}'::jsonb`);
  });

  it("a null or invalid commission setting refuses the booking", async () => {
    for (const bad of [`'null'`, `'"abc"'`, `'150'`, `'-5'`]) {
      await forceBilling(`jsonb_set(value, '{commission_percent}', ${bad}::jsonb)`);
      await expect(seedLifecycleBooking(db), `commission ${bad}`).rejects.toThrow(/BOOKING_COMMISSION_SETTING_INVALID/);
    }
    await forceBilling(`'${original}'::jsonb`);
  });

  it("commission snapshot is stored and consistent", async () => {
    const { bookingId } = await seedLifecycleBooking(db);
    const rows = await queryRows<{ pct: string; amt: string | null; net: string | null; ok: boolean }>(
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

describe("the settings write path refuses a commission that would stop bookings", () => {
  const cases: [string, string][] = [
    ["missing commission_percent", `value - 'commission_percent'`],
    ["missing commission_percent_online", `value - 'commission_percent_online'`],
    ["null commission_percent", `jsonb_set(value, '{commission_percent}', 'null')`],
    ["null commission_percent_online", `jsonb_set(value, '{commission_percent_online}', 'null')`],
    ["negative", `jsonb_set(value, '{commission_percent}', '-1')`],
    ["over 100", `jsonb_set(value, '{commission_percent}', '120')`],
    ["over the 50 cap", `jsonb_set(value, '{commission_percent_online}', '51')`],
    ["text", `jsonb_set(value, '{commission_percent}', '"15"')`],
  ];
  for (const [name, sql] of cases) {
    it(`refuses ${name} with an Arabic message`, async () => {
      const err = await tryBilling(sql);
      expect(err).toMatch(/BILLING_INVALID_COMMISSION/);
      expect(err).toMatch(/نسبة العمولة/);
    });
  }

  it("accepts valid rates", async () => {
    expect(await tryBilling(`value || '{"commission_percent": 12.5, "commission_percent_online": 0}'::jsonb`)).toBeUndefined();
    await forceBilling(`'${original}'::jsonb`);
  });
});
