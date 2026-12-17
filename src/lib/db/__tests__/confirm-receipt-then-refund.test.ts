/**
 * Contract (PR #924, migration 20261217190000_confirm_receipt_then_refund.sql):
 * confirm the money arrived, then refund; never refund unconfirmed money.
 *  - an admin may capture an InstaPay receipt on a cancelled booking; a provider or the
 *    customer may not;
 *  - a receipt on an active, not-completed booking still cannot be captured (#788);
 *  - capture, then the wallet refund, moves the exact amount once (idempotent);
 *  - the SQL situation is 'transferToConfirm' before capture and 'refundDue' after;
 *  - no receipt, or a payment not typed manual_transfer: an admin cannot capture it;
 *  - that capture never tells anyone the booking is "paid / ready": the customer gets one
 *    honest message, the provider nothing; active bookings keep the normal messages;
 *  - admin_record_payment_refund refunds captured money only.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  paymentStatus,
  queryRows,
  seedLifecycleBooking,
  setBookingStatusAsSystem,
  tryAsUser,
} from "./booking-lifecycle.harness";

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function receiptOn(
  status: "cancelled" | "no_show" | "confirmed" | "completed",
  opts: { proof?: boolean } = {},
) {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  if (status !== "confirmed") await setBookingStatusAsSystem(db, bookingId, status);
  const amount = (
    await queryRows<{ total: string }>(db, `SELECT price_total::text AS total FROM public.bookings WHERE id = $1`, [bookingId])
  )[0]!.total;
  const paymentId = randomUUID();
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.payments (id, booking_id, customer_id, amount, status, payment_method_id, proof_path, metadata)
       SELECT $1::uuid, $2::uuid, $3::uuid, $4::numeric, 'pending_review', m.id,
              CASE WHEN $5::boolean THEN 'receipts/' || $1 || '.jpg' END, '{}'::jsonb
       FROM public.payment_methods m WHERE m.code = 'instapay'`,
      [paymentId, bookingId, IDS.customer, amount, opts.proof !== false],
    ),
  );
  return { bookingId, paymentId, amount: Number(amount) };
}

const capture = (user: string, paymentId: string) =>
  tryAsUser(db, user, `SELECT public.provider_review_manual_payment($1::uuid, 'capture') AS payload`, [paymentId]);

async function situation(paymentId: string) {
  const r = await tryAsUser(
    db,
    IDS.adminUser,
    `SELECT public.admin_payment_situation(p.status::text, p.payment_method_type, p.method::text, p.proof_path,
       b.status::text, false, p.metadata) AS s
     FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id WHERE p.id = $1`,
    [paymentId],
  );
  expect(r.error).toBeUndefined();
  return (r.rows?.[0] as { s: string }).s;
}

async function walletBalance() {
  const r = await asServiceRole(db, () =>
    queryRows<{ b: string }>(db, `SELECT public.customer_wallet_balance_internal($1::uuid)::text AS b`, [IDS.customer]),
  );
  return Number(r[0]?.b ?? 0);
}

describe("confirm a receipt on a cancelled booking, then refund it", () => {
  it("only an admin can capture a receipt on a cancelled booking", async () => {
    const { paymentId } = await receiptOn("cancelled");
    expect(await situation(paymentId)).toBe("transferToConfirm");
    expect((await capture(IDS.providerUser, paymentId)).error).toMatch(/cannot be captured/);
    expect((await capture(IDS.customer, paymentId)).error).toMatch(/not authorized|cannot be captured/);
    const admin = await capture(IDS.adminUser, paymentId);
    expect(admin.error).toBeUndefined();
    expect((admin.rows?.[0] as { payload: { status: string } }).payload.status).toBe("captured");
    expect(await situation(paymentId)).toBe("refundDue");
  });

  it("keeps the completed-only rule for an active booking, even for an admin", async () => {
    const { paymentId } = await receiptOn("confirmed");
    expect((await capture(IDS.adminUser, paymentId)).error).toMatch(/cannot be captured until the booking is completed/);
  });

  it("capture then wallet refund moves the exact amount once", async () => {
    const { bookingId, paymentId, amount } = await receiptOn("cancelled");
    expect((await capture(IDS.adminUser, paymentId)).error).toBeUndefined();
    const before = await walletBalance();
    const key = `refund-${bookingId}`;
    const refund = () =>
      tryAsUser(db, IDS.adminUser, `SELECT public.admin_refund_booking_to_wallet($1::uuid, $2::numeric, $3, $4) AS r`, [
        bookingId,
        amount,
        "رد إيصال مؤكد",
        key,
      ]);
    const first = await refund();
    expect(first.error).toBeUndefined();
    expect(await walletBalance()).toBe(before + amount);
    await refund();
    expect(await walletBalance(), "a repeated refund never pays twice").toBe(before + amount);
  });

  it("refuses an admin capture on a cancelled booking without a receipt", async () => {
    const { paymentId } = await receiptOn("cancelled", { proof: false });
    expect((await capture(IDS.adminUser, paymentId)).error).toMatch(/cannot be captured/);
    expect(await paymentStatus(db, paymentId)).toBe("pending_review");
  });

  it("uses the strict manual_transfer type in capture and in the situation", async () => {
    const { paymentId } = await receiptOn("cancelled");
    // A row whose stored type is not manual_transfer (triggers off: test setup only).
    await db.exec(
      `ALTER TABLE public.payments DISABLE TRIGGER USER;
       UPDATE public.payments SET payment_method_type = 'cash' WHERE id = '${paymentId}';
       ALTER TABLE public.payments ENABLE TRIGGER USER;`,
    );
    const row = await queryRows<{ t: string; code: string | null }>(
      db,
      `SELECT payment_method_type AS t, payment_method_code AS code FROM public.payments WHERE id = $1`,
      [paymentId],
    );
    expect(row[0]!.t).toBe("cash");
    expect(await situation(paymentId)).not.toBe("transferToConfirm");
    expect((await capture(IDS.adminUser, paymentId)).error).toMatch(/cannot be captured/);
  });

  it("a capture on a cancelled or no-show booking never says paid / ready", async () => {
    for (const status of ["cancelled", "no_show"] as const) {
      const { bookingId, paymentId } = await receiptOn(status);
      expect((await capture(IDS.adminUser, paymentId)).error).toBeUndefined();
      const notes = await queryRows<{ user_id: string; type: string; body_ar: string }>(
        db,
        `SELECT user_id::text, type, body_ar FROM public.notifications
          WHERE booking_id = $1 AND payload->>'payment_id' = $2`,
        [bookingId, paymentId],
      );
      expect(notes.filter((n) => n.type === "payment_received")).toEqual([]);
      expect(notes.filter((n) => n.user_id === IDS.providerUser)).toEqual([]);
      const mine = notes.filter((n) => n.user_id === IDS.customer);
      expect(mine).toHaveLength(1);
      expect(mine[0]!.type).toBe("transfer_received_refund_due");
      expect(mine[0]!.body_ar).toBe("استلمنا تحويلك، وسنعيد المبلغ إلى محفظتك");
    }
  });

  it("an active (completed) booking still gets the normal paid messages", async () => {
    const { bookingId, paymentId } = await receiptOn("completed");
    expect((await capture(IDS.adminUser, paymentId)).error).toBeUndefined();
    const notes = await queryRows<{ user_id: string; type: string }>(
      db,
      `SELECT user_id::text, type FROM public.notifications
        WHERE booking_id = $1 AND payload->>'payment_id' = $2`,
      [bookingId, paymentId],
    );
    expect(notes.filter((n) => n.type === "payment_received").map((n) => n.user_id).sort()).toEqual(
      [IDS.customer, IDS.providerUser].sort(),
    );
    expect(notes.some((n) => n.type === "transfer_received_refund_due")).toBe(false);
  });

  it("admin_record_payment_refund refuses an unconfirmed receipt, then refunds once captured", async () => {
    const { paymentId } = await receiptOn("cancelled");
    const record = () =>
      tryAsUser(db, IDS.adminUser, `SELECT public.admin_record_payment_refund($1::uuid, 'IP-924')`, [paymentId]);
    expect((await record()).error).toMatch(/no money to refund/);
    expect(await paymentStatus(db, paymentId)).toBe("pending_review");
    expect((await capture(IDS.adminUser, paymentId)).error).toBeUndefined();
    expect((await record()).error).toBeUndefined();
    expect(await paymentStatus(db, paymentId)).toBe("refunded");
  });
});
