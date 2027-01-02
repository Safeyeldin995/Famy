/**
 * In-home behaviour after start_at (#1090): cancel is allowed but money is held for admin.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  cancellationReasonFor,
  createBookingLifecycleDb,
  IDS,
  paymentStatus,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { tryAsService } from "./contracts/contract.harness";

let db: PGlite;
let customerReason: string;
let providerReason: string;
const INTEGRATION = 4343;
let nextOrder = 9_300_000;
let nextTxn = 9_700_000;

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

describe("in-home confirmed after start_at (#1090)", () => {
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
    const orderId = nextOrder++;
    await tryAsService(
      db,
      `UPDATE public.payments SET payment_method_type = 'online', payment_method_code = 'paymob', method = 'paymob',
         paymob_order_id = $2, paymob_integration_id = $3, currency = 'EGP'
       WHERE id = $1`,
      [paymobId, orderId, INTEGRATION],
    );
    const amountRow = await queryRows<{ amount: string }>(db, "SELECT amount::text AS amount FROM public.payments WHERE id = $1", [
      paymobId,
    ]);
    const amount = Number(amountRow[0]!.amount);
    const hook = await tryAsService(
      db,
      "SELECT public.paymob_apply_transaction_webhook($1::bigint, $2::bigint, $3::bigint, 'EGP', true, false, $4::bigint, 'ref', '{}'::jsonb)",
      [nextTxn++, orderId, INTEGRATION, Math.round(amount * 100)],
    );
    expect(hook.error).toBeUndefined();
    expect(await paymentStatus(db, paymobId)).toBe("captured");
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

  it("opens an admin money hold instead of refunding after start", async () => {
    const bookingId = await confirmedPastStart();
    expect(
      (await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [bookingId, customerReason]))
        .error,
    ).toBeUndefined();
    const holds = await queryRows<{ status: string }>(
      db,
      "SELECT status FROM public.booking_admin_money_holds WHERE booking_id = $1",
      [bookingId],
    );
    expect(holds).toHaveLength(1);
    expect(holds[0]!.status).toBe("open");
    const credits = await queryRows(
      db,
      "SELECT 1 FROM public.customer_wallet_entries WHERE booking_id = $1 AND direction = 'credit'",
      [bookingId],
    );
    expect(credits).toHaveLength(0);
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