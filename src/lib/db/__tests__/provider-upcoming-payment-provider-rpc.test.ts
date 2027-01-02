import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { providerUpcomingBookingSubtitle } from "@/lib/provider/providerUpcomingPayment";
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

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

const expirySettings = { hoursAfterConfirm: 2, minutesBeforeStart: 60 };

async function capturePaymobOnline(paymobId: string, orderId: number) {
  const amountRows = await queryRows<{ amount: string }>(
    db,
    "SELECT amount::text AS amount FROM public.payments WHERE id = $1",
    [paymobId],
  );
  const amountCents = Math.round(Number(amountRows[0]!.amount) * 100);
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.payments
       SET paymob_order_id = $2, paymob_integration_id = 77,
           payment_method_type = 'online', payment_method_code = 'paymob', method = 'paymob'
       WHERE id = $1`,
      [paymobId, orderId],
    ),
  );
  await asServiceRole(db, () =>
    queryRows(
      db,
      `SELECT public.paymob_apply_transaction_webhook(
         $3::bigint, $1::bigint, 77, 'EGP', true, false, $2::bigint, 'capture'
       )`,
      [orderId, amountCents, orderId * 100 + 1],
    ),
  );
}

async function providerPayment(bookingId: string) {
  const rpc = await tryAsUser(
    db,
    IDS.providerUser,
    "SELECT public.provider_booking_payment($1::uuid) AS payment",
    [bookingId],
  );
  expect(rpc.error).toBeUndefined();
  return rpc.rows?.[0]?.payment as Record<string, unknown> | null;
}

async function bookingSnapshot(bookingId: string) {
  const rows = await queryRows<{
    service_mode: string;
    status: string;
    start_at: string;
    status_changed_at: string | null;
  }>(db, `SELECT service_mode::text, status::text, start_at::text, status_changed_at::text FROM public.bookings WHERE id = $1`, [
    bookingId,
  ]);
  return rows[0]!;
}

async function makeOnline(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings
    SET service_mode = 'online', status_changed_at = now() - interval '30 minutes'
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

function subtitle(booking: Awaited<ReturnType<typeof bookingSnapshot>>, payment: unknown) {
  return providerUpcomingBookingSubtitle(
    booking,
    payment as never,
    expirySettings,
    "en",
    { paymentsLoaded: true },
  );
}

describe("provider upcoming payment hints use provider_booking_payment", () => {
  it("provider cannot read payments table; RPC reflects paid online, unpaid online, receipt review, and in-person cash", async () => {
    const { bookingId: cashHomeId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const { bookingId: onlinePaidId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const { bookingId: onlineDueId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const { bookingId: reviewId } = await seedLifecycleBooking(db, { status: "confirmed" });

    const { paymobId: paidPayId, cashId: paidCashId } = await seedPaymentsForBooking(db, onlinePaidId);
    const { paymobId: duePayId, cashId: dueCashId } = await seedPaymentsForBooking(db, onlineDueId);
    const { paymobId: reviewPayId, cashId: reviewCashId } = await seedPaymentsForBooking(
      db,
      reviewId,
    );
    const { cashId } = await seedPaymentsForBooking(db, cashHomeId);

    await asServiceRole(db, async () => {
      await db.query(`DELETE FROM public.payments WHERE id = ANY($1::uuid[])`, [
        [paidCashId, dueCashId, reviewCashId],
      ]);
      await db.query(`DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2`, [
        onlinePaidId,
        paidPayId,
      ]);
      await db.query(`DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2`, [
        onlineDueId,
        duePayId,
      ]);
      await db.query(
        `UPDATE public.payments SET payment_method_type = 'online', payment_method_code = 'paymob', method = 'paymob' WHERE id = $1`,
        [duePayId],
      );
      await db.query(
        `UPDATE public.payments SET status = 'pending_review', payment_method_type = 'manual_transfer' WHERE id = $1`,
        [reviewPayId],
      );
      await db.query(`DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2`, [
        reviewId,
        reviewPayId,
      ]);
      await db.query(`DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2`, [
        cashHomeId,
        cashId,
      ]);
    });

    await capturePaymobOnline(paidPayId, 881001);
    await makeOnline(onlinePaidId);
    await makeOnline(onlineDueId);
    await makeOnline(reviewId);

    const direct = await tryAsUser(
      db,
      IDS.providerUser,
      "SELECT id FROM public.payments WHERE booking_id = ANY($1::uuid[])",
      [[cashHomeId, onlinePaidId, onlineDueId, reviewId]],
    );
    expect(direct.rows ?? []).toHaveLength(0);

    const cashSnap = await providerPayment(cashHomeId);
    const paidSnap = await providerPayment(onlinePaidId);
    const dueSnap = await providerPayment(onlineDueId);
    const reviewSnap = await providerPayment(reviewId);

    expect(subtitle(await bookingSnapshot(cashHomeId), cashSnap)).toBeNull();
    expect(subtitle(await bookingSnapshot(onlinePaidId), paidSnap)).toBeNull();
    expect(subtitle(await bookingSnapshot(onlineDueId), dueSnap)?.key).toMatch(/upcomingAwaitingPayment/);
    expect(subtitle(await bookingSnapshot(reviewId), reviewSnap)?.key).toMatch(/upcomingAwaitingPayment/);

    const batch = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT booking_id, payment FROM public.provider_bookings_payment($1::uuid[])`,
      [[onlineDueId, onlinePaidId]],
    );
    expect(batch.error).toBeUndefined();
    expect(batch.rows).toHaveLength(2);
  });
});