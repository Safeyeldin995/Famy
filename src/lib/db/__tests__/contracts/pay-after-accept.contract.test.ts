/**
 * Contract: an online lesson is paid only after the teacher accepts it.
 * Server side of the shared rule canPayBookingNow (src/lib/booking/canPayNow.ts).
 *
 * Latest definitions:
 *   booking_payment_block_reason ......... 20261217210000_pay_after_teacher_accepts.sql
 *   booking_can_accept_payment ........... 20261217210000_pay_after_teacher_accepts.sql
 *   assert_booking_can_accept_payment .... 20261217210000_pay_after_teacher_accepts.sql
 *   tg_guard_payment_writes .............. 20261217210000_pay_after_teacher_accepts.sql
 *   customer_apply_wallet_at_checkout .... 20261217210000_pay_after_teacher_accepts.sql
 *   paymob_reserve_checkout .............. 20261217210000_pay_after_teacher_accepts.sql
 *
 * Rule inventory (rule -> test):
 *  booking_payment_block_reason / booking_can_accept_payment / assert_booking_can_accept_payment
 *   P1 mirrors canPayBookingNow for every mode and status ............... "rule: helper mirrors the shared rule"
 *  tg_guard_payment_writes
 *   P2 customer cannot create a payment on a pending online lesson ....... "rule: pending online insert is refused"
 *   P3 confirmed online and pending in-home inserts are allowed ......... "rule: confirmed online and pending home inserts are allowed"
 *  customer_apply_wallet_at_checkout
 *   P4 no wallet spend on a pending online lesson; confirmed is allowed . "rule: wallet checkout waits for the teacher"
 *  paymob_reserve_checkout
 *   P5 no Paymob reservation on a pending online lesson; confirmed is ok  "rule: Paymob reservation waits for the teacher"
 *  paymob_apply_transaction_webhook (unchanged)
 *   P6 an existing intention still applies when the webhook arrives ..... "rule: webhook on an existing intention still applies"
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createBookingLifecycleDb,
  IDS,
  paymentStatus,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  setBookingStatusAsSystem,
  tryAsUser,
  type BookingStatus,
} from "../booking-lifecycle.harness";
import { tryAsService } from "./contract.harness";

let db: PGlite;
const INTEGRATION = 4343;
let nextOrder = 7_300_000;
let nextTxn = 8_300_000;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

/** A fresh booking (no payments) at the given status and delivery mode. */
async function booking(status: BookingStatus, mode: "online" | "in_person"): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  if (status !== "confirmed") await setBookingStatusAsSystem(db, bookingId, status);
  if (mode === "online") await setMode(bookingId, "online");
  return bookingId;
}

/** Test database only: changes delivery mode / status without the booking triggers. */
async function setMode(bookingId: string, mode: string, status?: BookingStatus): Promise<void> {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER USER;
    UPDATE public.bookings SET service_mode = '${mode}'${status ? `, status = '${status}'` : ""} WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER USER;
  `);
}

const reason = async (bookingId: string) =>
  (
    await queryRows<{ r: string | null }>(db, "SELECT public.booking_payment_block_reason($1::uuid) AS r", [bookingId])
  )[0]?.r ?? null;

const customerInsert = (bookingId: string) =>
  tryAsUser(
    db,
    IDS.customer,
    `INSERT INTO public.payments (booking_id, customer_id, amount, currency, payment_method_id)
     SELECT b.id, b.customer_id, b.price_total + COALESCE(b.carried_fees_amount, 0), 'EGP', m.id
     FROM public.bookings b, public.payment_methods m WHERE b.id = $1 AND m.code = 'paymob'`,
    [bookingId],
  );

/** A pending Paymob card payment created by the system while the booking was payable. */
async function cardPayment(bookingId: string): Promise<{ paymentId: string; orderId: number; cents: number }> {
  const { paymobId } = await seedPaymentsForBooking(db, bookingId);
  await tryAsService(db, "DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2", [bookingId, paymobId]);
  const orderId = nextOrder++;
  const r = await tryAsService(
    db,
    `UPDATE public.payments SET payment_method_type = 'online', payment_method_code = 'paymob', method = 'paymob',
       paymob_order_id = $2, paymob_integration_id = $3, currency = 'EGP'
     WHERE id = $1 RETURNING round(amount * 100)::bigint::text AS cents`,
    [paymobId, orderId, INTEGRATION],
  );
  expect(r.error).toBeUndefined();
  return { paymentId: paymobId, orderId, cents: Number((r.rows?.[0] as { cents: string }).cents) };
}

describe("pay after the teacher accepts", () => {
  it("rule: helper mirrors the shared rule", async () => {
    expect(await reason(await booking("pending", "online"))).toBe("BOOKING_NOT_PAYABLE_YET");
    expect(await reason(await booking("confirmed", "online"))).toBeNull();
    expect(await reason(await booking("pending", "in_person"))).toBeNull();
    expect(await reason(await booking("confirmed", "in_person"))).toBeNull();
    expect(await reason(await booking("cancelled", "online"))).toBe("BOOKING_CLOSED");
    expect(await reason(await booking("in_progress", "in_person"))).toBe("BOOKING_CLOSED");
    expect(await reason(randomUUID())).toBe("BOOKING_NOT_FOUND");
    const ok = await queryRows<{ ok: boolean }>(db, "SELECT public.booking_can_accept_payment($1::uuid) AS ok", [
      await booking("pending", "online"),
    ]);
    expect(ok[0]?.ok).toBe(false);
  });

  it("rule: pending online insert is refused", async () => {
    await seedPaymentsForBooking(db, (await seedLifecycleBooking(db, { status: "confirmed" })).bookingId);
    const id = await booking("pending", "online");
    const r = await customerInsert(id);
    expect(r.error).toMatch(/BOOKING_NOT_PAYABLE_YET/);
    const rows = await queryRows(db, "SELECT 1 FROM public.payments WHERE booking_id = $1", [id]);
    expect(rows).toHaveLength(0);
  });

  it("rule: confirmed online and pending home inserts are allowed", async () => {
    for (const id of [await booking("confirmed", "online"), await booking("pending", "in_person")]) {
      const r = await customerInsert(id);
      expect(r.error).toBeUndefined();
    }
  });

  it("rule: wallet checkout waits for the teacher", async () => {
    const pendingId = await booking("confirmed", "in_person");
    const pending = await cardPayment(pendingId);
    await setMode(pendingId, "online", "pending");
    const wallet = (paymentId: string) =>
      tryAsUser(db, IDS.customer, "SELECT public.customer_apply_wallet_at_checkout($1::uuid) AS r", [paymentId]);
    expect((await wallet(pending.paymentId)).error).toMatch(/BOOKING_NOT_PAYABLE_YET/);

    const confirmedId = await booking("confirmed", "in_person");
    const confirmed = await cardPayment(confirmedId);
    await setMode(confirmedId, "online");
    expect((await wallet(confirmed.paymentId)).error).toBeUndefined();
  });

  it("rule: Paymob reservation waits for the teacher", async () => {
    const pendingId = await booking("confirmed", "in_person");
    const pending = await cardPayment(pendingId);
    await setMode(pendingId, "online", "pending");
    const reserve = (paymentId: string) =>
      tryAsService(db, "SELECT public.paymob_reserve_checkout($1::uuid, 'card') AS r", [paymentId]);
    expect((await reserve(pending.paymentId)).error).toMatch(/BOOKING_NOT_PAYABLE_YET/);

    const confirmedId = await booking("confirmed", "in_person");
    const confirmed = await cardPayment(confirmedId);
    await setMode(confirmedId, "online");
    expect((await reserve(confirmed.paymentId)).error).toBeUndefined();
  });

  it("rule: webhook on an existing intention still applies", async () => {
    const id = await booking("confirmed", "in_person");
    const { paymentId, orderId, cents } = await cardPayment(id);
    await setMode(id, "online", "pending");
    const r = await tryAsService(
      db,
      `SELECT public.paymob_apply_transaction_webhook($1::bigint, $2::bigint, $3::bigint, 'EGP', true, false, $4::bigint, 'ref', '{}'::jsonb) AS r`,
      [nextTxn++, orderId, INTEGRATION, cents],
    );
    expect(r.error).toBeUndefined();
    expect(await paymentStatus(db, paymentId)).toBe("captured");
  });
});
