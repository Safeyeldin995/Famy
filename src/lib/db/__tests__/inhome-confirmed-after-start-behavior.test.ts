/**
 * Documents today's in-home behaviour when a booking stays confirmed after start_at (#1086 §7).
 * This issue does not change in-home rules; these tests guard the Product Owner brief.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";

let db: PGlite;
let customerReason: string;
let providerReason: string;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  const reasons = await queryRows<{ code: string; id: string }>(
    db,
    "SELECT code, id FROM public.cancellation_reasons WHERE code IN ('customer_change_of_plans', 'provider_emergency')",
  );
  customerReason = reasons.find((r) => r.code === "customer_change_of_plans")!.id;
  providerReason = reasons.find((r) => r.code === "provider_emergency")!.id;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe("in-home confirmed after start_at (unchanged behaviour)", () => {
  async function confirmedPastStart() {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.exec(`
        UPDATE public.bookings
        SET start_at = now() - interval '30 minutes',
            end_at = now() + interval '90 minutes',
            service_mode = 'in_person'
        WHERE id = '${bookingId}';
      `),
    );
    const { paymobId } = await seedPaymentsForBooking(db, bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    return bookingId;
  }

  it("lets the customer and provider cancel while still confirmed after start", async () => {
    const bookingId = await confirmedPastStart();
    const customerCancel = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.cancel_booking($1, $2, NULL)",
      [bookingId, customerReason],
    );
    expect(customerCancel.error).toBeUndefined();

    const bookingId2 = await confirmedPastStart();
    const providerCancel = await tryAsUser(
      db,
      IDS.providerUser,
      "SELECT public.cancel_booking($1, $2, NULL)",
      [bookingId2, providerReason],
    );
    expect(providerCancel.error).toBeUndefined();
  });

  it("charges the customer cancellation fee when inside the free window cutoff", async () => {
    const bookingId = await confirmedPastStart();
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.settings SET value = '{"fee_mode":"fixed","fee_value":50,"free_cancel_hours":48}'::jsonb
         WHERE key = 'cancellation_policy'`,
      ),
    );
    const fee = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.booking_cancellation_fee($1) AS fee",
      [bookingId],
    );
    expect(fee.error).toBeUndefined();
    expect(Number(fee.rows?.[0]?.fee)).toBe(50);
  });

  it("does not allow no-show while still confirmed (only on_the_way or arrived)", async () => {
    const bookingId = await confirmedPastStart();
    const noShow = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.report_no_show($1, 'provider absent', '{}'::text[])`,
      [bookingId],
    );
    expect(noShow.ok).toBe(false);
    expect(noShow.error).toMatch(/on the way or has arrived/i);
  });
});
