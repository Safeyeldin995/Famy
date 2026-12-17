import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  asUser,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  setBookingStatusAsSystem,
} from "./booking-lifecycle.harness";

/**
 * F5 admin money: #785 one "needs a decision" number for the home card, the
 * sidebar badge and Payments; #788 transfer receipts before the lesson ends are
 * waiting, not work.
 */
let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  // Seeds the admin, customer and provider accounts the checks run as.
  await seedLifecycleBooking(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

type Counts = Record<string, number>;

async function counts(): Promise<Counts> {
  const rows = await asUser(db, IDS.adminUser, () =>
    queryRows<{ payload: Counts }>(db, `SELECT public.admin_payment_queue_counts() AS payload`),
  );
  return rows[0].payload;
}

async function queueIds(tab: string): Promise<string[]> {
  const rows = await asUser(db, IDS.adminUser, () =>
    queryRows<{ payload: { items: Array<{ id: string | null }> } }>(
      db,
      `SELECT public.admin_payment_queue($1, '', 100, 0) AS payload`,
      [tab],
    ),
  );
  return rows[0].payload.items.map((i) => i.id ?? "");
}

async function homePaymentsCount(): Promise<number> {
  const rows = await asUser(db, IDS.adminUser, () =>
    queryRows<{ item_count: string }>(
      db,
      `SELECT item_count::text FROM public.admin_work_queue_counts() WHERE queue = 'payments_pending_review'`,
    ),
  );
  return Number(rows[0].item_count);
}

async function transferReceipt(): Promise<{ bookingId: string; paymentId: string }> {
  const { bookingId } = await seedLifecycleBooking(db);
  const { cashId, paymobId } = await seedPaymentsForBooking(db, bookingId);
  // Only the transfer: the seeded cash row would become "cash to confirm" on completion.
  await asServiceRole(db, () => db.query(`DELETE FROM public.payments WHERE id = $1`, [cashId]));
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.payments
         SET status = 'pending_review', payment_method_type = 'manual_transfer',
             payment_method_code = 'instapay', method = 'instapay',
             proof_path = 'customer/receipt.jpg'
       WHERE id = $1`,
      [paymobId],
    ),
  );
  return { bookingId, paymentId: paymobId };
}

describe("F5 admin payment counts", () => {
  it("a receipt before the lesson ends is waiting, not a decision (#788)", async () => {
    const before = await counts();
    const { bookingId, paymentId } = await transferReceipt();
    await setBookingStatusAsSystem(db, bookingId, "confirmed");

    const waiting = await counts();
    expect(waiting.receipts_waiting).toBe((before.receipts_waiting ?? 0) + 1);
    expect(waiting.receipts_ready).toBe(before.receipts_ready);
    expect(waiting.needs_action).toBe(before.needs_action);
    expect(await queueIds("receipts_waiting")).toContain(paymentId);
    expect(await queueIds("needs_action")).not.toContain(paymentId);
    expect(await queueIds("receipts_ready")).not.toContain(paymentId);

    await setBookingStatusAsSystem(db, bookingId, "completed");
    const ready = await counts();
    expect(ready.receipts_waiting).toBe(before.receipts_waiting ?? 0);
    expect(ready.receipts_ready).toBe(before.receipts_ready + 1);
    expect(ready.needs_action).toBe(before.needs_action + 1);
    expect(await queueIds("receipts_ready")).toContain(paymentId);
    expect(await queueIds("needs_action")).toContain(paymentId);
  });

  it("the home card and the sidebar badge use the same number as Payments (#785)", async () => {
    const c = await counts();
    expect(c.decisions_total).toBe(c.needs_action + c.fee_payments);
    expect(await homePaymentsCount()).toBe(c.decisions_total);
  });

  it("the situation reads reviewAfterLesson only while the lesson is not completed", async () => {
    const rows = await asUser(db, IDS.adminUser, () =>
      queryRows<{ before: string; done: string; closed: string }>(
        db,
        `SELECT
           public.admin_payment_situation('pending_review', 'manual_transfer', 'instapay', 'r.jpg', 'confirmed', false, '{}'::jsonb) AS before,
           public.admin_payment_situation('pending_review', 'manual_transfer', 'instapay', 'r.jpg', 'completed', false, '{}'::jsonb) AS done,
           public.admin_payment_situation('pending_review', 'manual_transfer', 'instapay', 'r.jpg', 'cancelled', false, '{}'::jsonb) AS closed`,
      ),
    );
    // PR #924 policy: an unconfirmed receipt on a cancelled booking is confirmed (then
    // refunded) or rejected first; it is never a refund due on its own.
    expect(rows[0]).toEqual({ before: "reviewAfterLesson", done: "review", closed: "transferToConfirm" });
  });

  it("non-admins still cannot read the counts", async () => {
    await expect(
      asUser(db, IDS.customer, () =>
        queryRows(db, `SELECT public.admin_payment_queue_counts() AS payload`),
      ),
    ).rejects.toThrow();
  });
});
