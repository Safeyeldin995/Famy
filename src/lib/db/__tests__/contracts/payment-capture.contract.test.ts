/**
 * Contract: who may capture a payment, in which booking states, and how.
 *
 * Latest definitions:
 *   tg_validate_payment_capture ........ 20261217190000_confirm_receipt_then_refund.sql:473
 *   provider_review_manual_payment ..... 20261231193000_booking_money_admin_hold.sql
 *   maybe_queue_held_money_after_payment_capture ... 20261231193000_booking_money_admin_hold.sql
 *   paymob_apply_transaction_webhook ... 20261125140300_audit_security_money_batch.sql:451
 *
 * Rule inventory (rule -> test):
 *  tg_validate_payment_capture
 *   C1 Paymob card money is captured only by the verified webhook ....... "rule: card payment cannot be captured by hand"
 *   C2 home-visit payment waits for a completed booking ................ "rule: cash on an active home booking cannot be captured"
 *   C3 cash on a completed booking may be captured by the provider ...... "rule: provider captures cash on a completed booking"
 *   C4 a receipt (InstaPay) is captured only by an admin ................ "rule: provider cannot capture a receipt; admin can"
 *   C5 admin may capture a receipt on a cancelled booking, receipt needed "rule: cancelled booking receipt needs proof and an admin"
 *   C6 online lesson money may be captured by the system before the lesson "rule: online lesson payment can be captured early by the system"
 *  provider_review_manual_payment
 *   M1 signed-in caller ................................................. "rule: review needs a signed-in caller"
 *   M2 action is capture or reject ...................................... "rule: unknown review action is refused"
 *   M3 payment exists ................................................... "rule: unknown payment is refused"
 *   M4 only the booking's provider or an admin .......................... "rule: customer and other providers cannot review"
 *   M5 never for gateway (Paymob) payments .............................. "rule: gateway payments cannot be reviewed"
 *   M6 only pending / pending_review (idempotent: no second capture) .... "rule: a reviewed payment cannot be reviewed again"
 *   M7 capture needs a completed booking (except C5) .................... "rule: capture on an active booking is refused"
 *   M8 reject stores the reason (receipts: admin only, write guard) ..... "rule: reject stores the reason"
 *  paymob_apply_transaction_webhook
 *   W1 transaction and order ids, success and pending flags required .... "rule: malformed webhook is refused"
 *   W2 amount, currency, integration and method must match .............. "rule: mismatched amount or currency is refused"
 *   W3 success captures and records the event ........................... "rule: success captures the payment"
 *   W4 the same transaction twice is a no-op ............................ "rule: duplicate transaction is a no-op"
 *   W5 a captured payment ignores later transactions .................... "rule: captured payment ignores a second transaction"
 *   W6 a transaction id cannot move to another payment .................. "rule: a transaction cannot be reused for another payment"
 *   W7 failure rejects with a reason .................................... "rule: failure rejects the payment"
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
  tryAsAnon,
  tryAsUser,
  type BookingStatus,
} from "../booking-lifecycle.harness";
import { tryAsService } from "./contract.harness";

let db: PGlite;
const INTEGRATION = 4242;
let nextOrder = 7_100_000;
let nextTxn = 8_100_000;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function bookingAt(status: BookingStatus): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  if (status !== "confirmed") await setBookingStatusAsSystem(db, bookingId, status);
  return bookingId;
}

async function receipt(bookingId: string, proof = true): Promise<string> {
  const id = randomUUID();
  const r = await tryAsService(
    db,
    `INSERT INTO public.payments (id, booking_id, customer_id, amount, status, payment_method_id, proof_path, metadata)
     SELECT $1::uuid, b.id, b.customer_id, b.price_total, 'pending_review', m.id,
            CASE WHEN $3::boolean THEN 'receipts/' || $1 || '.jpg' END, '{}'::jsonb
     FROM public.bookings b, public.payment_methods m WHERE b.id = $2 AND m.code = 'instapay'`,
    [id, bookingId, proof],
  );
  expect(r.error).toBeUndefined();
  return id;
}

/** A pending Paymob card payment bound to a fresh order id. */
async function cardPayment(bookingId: string): Promise<{ paymentId: string; orderId: number; cents: number }> {
  const { paymobId } = await seedPaymentsForBooking(db, bookingId);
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

function webhook(
  orderId: number,
  txn: number,
  cents: number,
  opts: { success?: boolean; pending?: boolean; currency?: string } = {},
) {
  return tryAsService(
    db,
    `SELECT public.paymob_apply_transaction_webhook($1::bigint, $2::bigint, $3::bigint, $4, $5, $6, $7::bigint, 'ref', '{}'::jsonb) AS r`,
    [txn, orderId, INTEGRATION, opts.currency ?? "EGP", opts.success ?? true, opts.pending ?? false, cents],
  );
}

const review = (user: string, paymentId: string, action = "capture", reason: string | null = null) =>
  tryAsUser(db, user, "SELECT public.provider_review_manual_payment($1::uuid, $2, $3) AS r", [paymentId, action, reason]);

describe("payment capture trigger", () => {
  it("rule: card payment cannot be captured by hand", async () => {
    const id = await bookingAt("completed");
    const { paymentId } = await cardPayment(id);
    const r = await tryAsService(db, "UPDATE public.payments SET status = 'captured' WHERE id = $1", [paymentId]);
    expect(r.error).toMatch(/only be captured by the verified webhook/);
    const admin = await tryAsUser(db, IDS.adminUser, "UPDATE public.payments SET status = 'captured' WHERE id = $1", [
      paymentId,
    ]);
    expect(admin.ok).toBe(false);
    expect(await paymentStatus(db, paymentId)).toBe("pending");
  });

  it("rule: cash on an active home booking cannot be captured", async () => {
    const id = await bookingAt("confirmed");
    const { cashId } = await seedPaymentsForBooking(db, id);
    const r = await tryAsService(db, "UPDATE public.payments SET status = 'captured' WHERE id = $1", [cashId]);
    expect(r.error).toMatch(/cannot be captured until the booking is completed/);
  });

  it("rule: provider captures cash on a completed booking", async () => {
    const id = await bookingAt("completed");
    const { cashId } = await seedPaymentsForBooking(db, id);
    const r = await review(IDS.providerUser, cashId);
    expect(r.error).toBeUndefined();
    expect(await paymentStatus(db, cashId)).toBe("captured");
  });

  it("rule: provider cannot capture a receipt; admin can", async () => {
    const id = await bookingAt("completed");
    const paymentId = await receipt(id);
    // Refused by the payment write guard (tg_guard_payment_writes) before the capture trigger.
    expect((await review(IDS.providerUser, paymentId)).error).toMatch(/only be captured after admin review|Payment update not authorized/);
    expect(await paymentStatus(db, paymentId)).toBe("pending_review");
    expect((await review(IDS.adminUser, paymentId)).error).toBeUndefined();
    expect(await paymentStatus(db, paymentId)).toBe("captured");
  });

  it("rule: cancelled booking receipt needs proof and an admin", async () => {
    const id = await bookingAt("cancelled");
    const noProof = await receipt(id, false);
    expect((await review(IDS.adminUser, noProof)).error).toMatch(/cannot be captured/);
    const withProof = await receipt(id);
    expect((await review(IDS.providerUser, withProof)).error).toMatch(/cannot be captured/);
    expect((await review(IDS.adminUser, withProof)).error).toBeUndefined();
  });

  it("rule: online lesson payment can be captured early by the system", async () => {
    const id = await bookingAt("confirmed");
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER USER;
      UPDATE public.bookings SET service_mode = 'online' WHERE id = '${id}';
      ALTER TABLE public.bookings ENABLE TRIGGER USER;
    `);
    const paymentId = await receipt(id);
    const r = await tryAsService(db, "UPDATE public.payments SET status = 'captured' WHERE id = $1", [paymentId]);
    expect(r.error).toBeUndefined();
    expect(await paymentStatus(db, paymentId)).toBe("captured");
  });
});

describe("provider_review_manual_payment", () => {
  it("rule: review needs a signed-in caller", async () => {
    const paymentId = await receipt(await bookingAt("completed"));
    const r = await tryAsAnon(db, "SELECT public.provider_review_manual_payment($1::uuid, 'capture')", [paymentId]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Authentication required|permission denied/);
  });

  it("rule: unknown review action is refused", async () => {
    const paymentId = await receipt(await bookingAt("completed"));
    expect((await review(IDS.adminUser, paymentId, "approve")).error).toMatch(/Invalid payment review action/);
  });

  it("rule: unknown payment is refused", async () => {
    expect((await review(IDS.adminUser, randomUUID())).error).toMatch(/Payment not found/);
  });

  it("rule: customer and other providers cannot review", async () => {
    const paymentId = await receipt(await bookingAt("completed"));
    expect((await review(IDS.customer, paymentId)).error).toMatch(/not authorized/);
    expect((await review(IDS.otherProviderUser, paymentId)).error).toMatch(/not authorized/);
  });

  it("rule: gateway payments cannot be reviewed", async () => {
    const { paymentId } = await cardPayment(await bookingAt("completed"));
    expect((await review(IDS.adminUser, paymentId)).error).toMatch(/only be updated by the payment gateway/);
  });

  it("rule: a reviewed payment cannot be reviewed again", async () => {
    const paymentId = await receipt(await bookingAt("completed"));
    expect((await review(IDS.adminUser, paymentId)).error).toBeUndefined();
    expect((await review(IDS.adminUser, paymentId)).error).toMatch(/not awaiting review/);
    expect((await review(IDS.adminUser, paymentId, "reject", "x")).error).toMatch(/not awaiting review/);
  });

  it("rule: capture on an active booking is refused", async () => {
    const paymentId = await receipt(await bookingAt("in_progress"));
    expect((await review(IDS.adminUser, paymentId)).error).toMatch(/cannot be captured until the booking is completed/);
  });

  it("rule: reject stores the reason", async () => {
    const paymentId = await receipt(await bookingAt("confirmed"));
    // A provider cannot touch a receipt at all (write guard); the admin rejects it.
    expect((await review(IDS.providerUser, paymentId, "reject", "x")).error).toMatch(/not authorized/);
    expect((await review(IDS.adminUser, paymentId, "reject", "  wrong amount  ")).error).toBeUndefined();
    const row = await queryRows<{ status: string; reason: string }>(
      db,
      "SELECT status::text AS status, rejection_reason AS reason FROM public.payments WHERE id = $1",
      [paymentId],
    );
    expect(row[0]).toEqual({ status: "rejected", reason: "wrong amount" });
  });
});

describe("paymob_apply_transaction_webhook", () => {
  it("rule: malformed webhook is refused", async () => {
    expect((await webhook(0, nextTxn++, 100)).error).toMatch(/Invalid Paymob transaction/);
    expect((await webhook(nextOrder, 0, 100)).error).toMatch(/Invalid Paymob transaction/);
  });

  it("rule: mismatched amount or currency is refused", async () => {
    const { paymentId, orderId, cents } = await cardPayment(await bookingAt("confirmed"));
    expect((await webhook(orderId, nextTxn++, cents - 1)).error).toMatch(/does not match payment/);
    expect((await webhook(orderId, nextTxn++, cents, { currency: "USD" })).error).toMatch(/does not match payment/);
    expect(await paymentStatus(db, paymentId)).toBe("pending");
  });

  it("rule: success captures the payment", async () => {
    const { paymentId, orderId, cents } = await cardPayment(await bookingAt("confirmed"));
    const txn = nextTxn++;
    expect((await webhook(orderId, txn, cents)).error).toBeUndefined();
    expect(await paymentStatus(db, paymentId)).toBe("captured");
    const events = await queryRows<{ outcome: string }>(
      db,
      "SELECT outcome FROM public.paymob_webhook_events WHERE paymob_transaction_id = $1",
      [txn],
    );
    expect(events.map((e) => e.outcome)).toEqual(["captured"]);
  });

  it("rule: duplicate transaction is a no-op", async () => {
    const { orderId, cents } = await cardPayment(await bookingAt("confirmed"));
    const txn = nextTxn++;
    await webhook(orderId, txn, cents);
    const again = await webhook(orderId, txn, cents);
    expect(again.error).toBeUndefined();
    expect((again.rows?.[0]?.r as { duplicate?: boolean }).duplicate).toBe(true);
  });

  it("rule: captured payment ignores a second transaction", async () => {
    const { paymentId, orderId, cents } = await cardPayment(await bookingAt("confirmed"));
    await webhook(orderId, nextTxn++, cents);
    const second = await webhook(orderId, nextTxn++, cents, { success: false });
    expect((second.rows?.[0]?.r as { reason?: string }).reason).toBe("already_captured");
    expect(await paymentStatus(db, paymentId)).toBe("captured");
  });

  it("rule: a transaction cannot be reused for another payment", async () => {
    const first = await cardPayment(await bookingAt("confirmed"));
    const other = await cardPayment(await bookingAt("confirmed"));
    const txn = nextTxn++;
    await webhook(first.orderId, txn, first.cents);
    expect((await webhook(other.orderId, txn, other.cents)).error).toMatch(/already belongs to another payment/);
    expect(await paymentStatus(db, other.paymentId)).toBe("pending");
  });

  it("rule: failure rejects the payment", async () => {
    const { paymentId, orderId, cents } = await cardPayment(await bookingAt("confirmed"));
    expect((await webhook(orderId, nextTxn++, cents, { success: false })).error).toBeUndefined();
    expect(await paymentStatus(db, paymentId)).toBe("rejected");
  });
});
