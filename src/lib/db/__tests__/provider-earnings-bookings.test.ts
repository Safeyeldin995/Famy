import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { aggregateProviderEarnings } from "@/lib/earnings/aggregateProviderEarnings";
import { mapProviderEarningsBookings } from "@/lib/earnings/mapProviderEarningsBookings";
import {
  asServiceRole,
  completeHappyPath,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";

let db: PGlite;

async function rpcEarnings(userId: string, providerId: string) {
  return tryAsUser(db, userId, "SELECT public.provider_earnings_bookings($1::uuid) AS payload", [
    providerId,
  ]);
}

async function keepPaymob(bookingId: string, paymobId: string) {
  await asServiceRole(db, () =>
    db.query("DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2", [
      bookingId,
      paymobId,
    ]),
  );
}

async function capturePayment(paymentId: string, capturedAt?: string) {
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments
      SET status = 'captured',
          captured_at = ${capturedAt ? `'${capturedAt}'::timestamptz` : "now()"}
      WHERE id = '${paymentId}';
    `),
  );
}

async function patchBookingPrices(
  bookingId: string,
  patch: {
    net: number;
    commission: number;
    platform?: number;
    vat?: number;
    total?: number;
  },
) {
  const platform = patch.platform ?? 25;
  const vat = patch.vat ?? 42;
  const total = patch.total ?? patch.net + patch.commission + platform + vat;
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings
       SET price_provider_net = $2,
           price_commission_amount = $3,
           price_commission_percent = 12.5,
           price_platform_fee = $4,
           price_vat = $5,
           price_total = $6
       WHERE id = $1`,
      [bookingId, patch.net, patch.commission, platform, vat, total],
    ),
  );
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("provider_earnings_bookings", { concurrent: false }, () => {
  it("returns payment summaries for the signed-in provider and hides stranger bookings", async () => {
    const paid = await seedLifecycleBooking(db, { status: "completed" });
    const { paymobId } = await seedPaymentsForBooking(db, paid.bookingId);
    await keepPaymob(paid.bookingId, paymobId);
    await patchBookingPrices(paid.bookingId, { net: 258.75, commission: 45 });
    await capturePayment(paymobId, "2026-10-01T08:00:00.000Z");

    const cash = await seedLifecycleBooking(db, { status: "completed" });
    const cashPay = await seedPaymentsForBooking(db, cash.bookingId);
    await db.query("DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2", [
      cash.bookingId,
      cashPay.cashId,
    ]);
    await patchBookingPrices(cash.bookingId, { net: 170, commission: 45 });
    await capturePayment(cashPay.cashId, "2026-10-02T08:00:00.000Z");

    const unpaid = await seedLifecycleBooking(db, { status: "completed" });
    await patchBookingPrices(unpaid.bookingId, { net: 100, commission: 20 });

    const partial = await seedLifecycleBooking(db, { status: "completed" });
    const partialPay = await seedPaymentsForBooking(db, partial.bookingId);
    await keepPaymob(partial.bookingId, partialPay.paymobId);
    await patchBookingPrices(partial.bookingId, { net: 200, commission: 40 });
    await capturePayment(partialPay.paymobId, "2026-09-28T08:00:00.000Z");
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.payments
         SET status = 'partially_refunded',
             metadata = COALESCE(metadata, '{}'::jsonb)
               || jsonb_build_object('refund', jsonb_build_object('amount_refunded', 50))
         WHERE id = $1`,
        [partialPay.paymobId],
      ),
    );

    const refunded = await seedLifecycleBooking(db, { status: "completed" });
    const refundedPay = await seedPaymentsForBooking(db, refunded.bookingId);
    await keepPaymob(refunded.bookingId, refundedPay.paymobId);
    await patchBookingPrices(refunded.bookingId, { net: 150, commission: 30 });
    await capturePayment(refundedPay.paymobId);
    await asServiceRole(db, () =>
      db.query(`UPDATE public.payments SET status = 'refunded' WHERE id = $1`, [
        refundedPay.paymobId,
      ]),
    );

    const providerRows = await rpcEarnings(IDS.providerUser, IDS.provider);
    expect(providerRows.error).toBeUndefined();
    const mapped = mapProviderEarningsBookings(
      providerRows.rows?.[0]?.payload as Parameters<typeof mapProviderEarningsBookings>[0],
    );
    const byId = new Map(mapped.map((r) => [r.id, r]));

    expect(byId.get(paid.bookingId)?.payments?.[0]?.status).toBe("captured");
    expect(byId.get(cash.bookingId)?.payments?.[0]?.status).toBe("captured");
    expect(byId.get(unpaid.bookingId)?.payments ?? []).toHaveLength(0);

    expect(byId.get(partial.bookingId)?.payments?.[0]?.status).toBe("partially_refunded");
    expect(byId.get(refunded.bookingId)?.payments?.[0]?.status).toBe("refunded");

    const focusIds = new Set([
      paid.bookingId,
      cash.bookingId,
      unpaid.bookingId,
      partial.bookingId,
      refunded.bookingId,
    ]);
    const focus = mapped.filter((r) => r.id && focusIds.has(r.id));
    const totals = aggregateProviderEarnings(focus, new Date("2026-10-03T12:00:00.000Z"));
    expect(totals.captured.net).toBe(258.75 + 170);
    expect(totals.completedCount).toBe(2);

    const stranger = await rpcEarnings(IDS.otherProviderUser, IDS.provider);
    expect(stranger.error).toMatch(/Provider not found/);

    const direct = await tryAsUser(
      db,
      IDS.providerUser,
      "SELECT id FROM public.payments WHERE booking_id = $1",
      [paid.bookingId],
    );
    expect(direct.rows ?? []).toHaveLength(0);
  });

  it("keeps partial and full refunds out of captured totals like today", async () => {
    const partial = await seedLifecycleBooking(db, { status: "completed" });
    const { paymobId } = await seedPaymentsForBooking(db, partial.bookingId);
    await keepPaymob(partial.bookingId, paymobId);
    await patchBookingPrices(partial.bookingId, { net: 200, commission: 40 });
    await capturePayment(paymobId, "2026-10-01T08:00:00.000Z");
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.payments
         SET status = 'partially_refunded',
             metadata = jsonb_build_object('refund', jsonb_build_object('amount_refunded', 10))
         WHERE id = $1`,
        [paymobId],
      ),
    );

    const only = await rpcEarnings(IDS.providerUser, IDS.provider);
    const rows = mapProviderEarningsBookings(
      only.rows?.[0]?.payload as Parameters<typeof mapProviderEarningsBookings>[0],
    ).filter((r) => r.id === partial.bookingId);
    const totals = aggregateProviderEarnings(rows, new Date("2026-10-03T12:00:00.000Z"));
    expect(totals.captured).toEqual({ net: 0, bookingValue: 0 });
    expect(totals.completedCount).toBe(0);
  });

  it("aggregates mtd using the payment capture instant in Cairo", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "completed" });
    const { paymobId } = await seedPaymentsForBooking(db, bookingId);
    await keepPaymob(bookingId, paymobId);
    await patchBookingPrices(bookingId, { net: 100, commission: 20 });
    await capturePayment(paymobId, "2026-12-01T00:30:00.000Z");

    const rows = mapProviderEarningsBookings(
      (await rpcEarnings(IDS.providerUser, IDS.provider)).rows?.[0]?.payload as Parameters<
        typeof mapProviderEarningsBookings
      >[0],
    ).filter((r) => r.id === bookingId);

    const dec = aggregateProviderEarnings(rows, new Date("2026-12-01T09:00:00.000Z"));
    expect(dec.mtd.net).toBe(100);

    const nov = aggregateProviderEarnings(rows, new Date("2026-11-30T20:00:00.000Z"));
    expect(nov.mtd.net).toBe(0);
  });
});
