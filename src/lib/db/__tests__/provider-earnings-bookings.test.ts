import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  aggregateProviderEarnings,
  parseProviderEarningsSummary,
  providerEarnedNet,
} from "@/lib/earnings/aggregateProviderEarnings";
import {
  mapProviderEarningsBookings,
  type ProviderEarningsPageRpc,
} from "@/lib/earnings/mapProviderEarningsBookings";
import {
  asServiceRole,
  asUser,
  completeHappyPath,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

let db: PGlite;

function parsePage(raw: unknown): ProviderEarningsPageRpc {
  if (raw && typeof raw === "object" && "bookings" in (raw as object)) {
    return raw as ProviderEarningsPageRpc;
  }
  return { bookings: Array.isArray(raw) ? raw : [] };
}

async function rpcPage(userId: string, providerId: string) {
  return tryAsUser(db, userId, "SELECT public.provider_earnings_bookings($1::uuid) AS payload", [
    providerId,
  ]);
}

async function ledgerDebitsForBooking(bookingId: string) {
  const rows = await queryRows<{ amount: string }>(
    db,
    `SELECT COALESCE(SUM(amount), 0)::text AS amount
     FROM public.provider_ledger_entries
     WHERE booking_id = $1 AND direction = 'debit' AND kind = 'adjustment'
       AND note LIKE 'lesson_report_upheld:%'`,
    [bookingId],
  );
  return Number(rows[0]?.amount ?? 0);
}

async function keepCash(bookingId: string) {
  const seeded = await seedPaymentsForBooking(db, bookingId);
  await asServiceRole(db, () =>
    db.query(`DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2`, [
      bookingId,
      seeded.cashId,
    ]),
  );
  return seeded.cashId;
}

async function keepPaymob(bookingId: string) {
  const seeded = await seedPaymentsForBooking(db, bookingId);
  await asServiceRole(db, () =>
    db.query(`DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2`, [
      bookingId,
      seeded.paymobId,
    ]),
  );
  return seeded.paymobId;
}

async function captureCashAtVisitEnd(bookingId: string, cashId: string) {
  await completeHappyPath(db, bookingId);
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments
      SET status = 'captured', captured_at = now()
      WHERE id = '${cashId}';
    `),
  );
}

async function capturePaymob(bookingId: string, paymobId: string) {
  await completeHappyPath(db, bookingId);
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
    `),
  );
}

async function seedCapturedPaymobOnly(bookingId: string) {
  const method = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.payment_methods WHERE code = 'paymob' LIMIT 1",
  );
  const id = randomUUID();
  await asServiceRole(db, async () => {
    await db.exec("UPDATE public.payment_methods SET is_active = true WHERE code = 'paymob'");
    await db.query(
      `INSERT INTO public.payments (
         id, booking_id, customer_id, amount, status, payment_method_id,
         payment_method_type, payment_method_code, method, currency, metadata
       )
       SELECT $1, b.id, b.customer_id, b.price_total, 'pending', $3, 'online', 'paymob', 'paymob', 'EGP', '{}'::jsonb
       FROM public.bookings b WHERE b.id = $2`,
      [id, bookingId, method[0]!.id],
    );
    await db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${id}';
    `);
  });
  return id;
}

async function makeOnline(bookingId: string) {
  const endsAt = new Date(Date.now() - 10 * 60_000);
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings
    SET service_mode = 'online',
        start_at = timestamptz '${endsAt.toISOString()}' - interval '1 hour',
        end_at = timestamptz '${endsAt.toISOString()}',
        online_session_outcome = NULL,
        price_total = 200,
        price_provider_net = 160,
        price_commission_amount = 40,
        price_commission_percent = 20
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function reportLesson(bookingId: string) {
  const r = await tryAsUser(
    db,
    IDS.customer,
    "SELECT public.report_online_lesson_issue($1, 'absence', $2) AS id",
    [bookingId, "The tutor did not join the lesson at all."],
  );
  expect(r.error).toBeUndefined();
  return r.rows?.[0]?.id as string;
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await asServiceRole(db, () =>
    db.exec(`
      UPDATE public.settings
      SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('ledger_auto_from', (now() - interval '1 day'))
      WHERE key = 'provider_settlement';
    `),
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("provider_earnings_bookings", { concurrent: false }, () => {
  it("uses the shared funding-payment rule and blocks strangers", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const paymobId = await keepPaymob(bookingId);
    await capturePaymob(bookingId, paymobId);

    const page = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(page.bookings).find((r) => r.id === bookingId);
    expect(row?.payments?.[0]?.status).toBe("captured");

    const rpcPay = await tryAsUser(
      db,
      IDS.providerUser,
      "SELECT public.provider_booking_payment($1) AS p",
      [bookingId],
    );
    expect((rpcPay.rows?.[0]?.p as { status?: string })?.status).toBe("captured");

    expect((await rpcPage(IDS.otherProviderUser, IDS.provider)).error).toMatch(/Provider not found/);
  });

  it("matches ledger-backed online lesson earnings after a partial uphold", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await seedCapturedPaymobOnly(bookingId);
    await asServiceRole(db, () =>
      db.query(`UPDATE public.bookings SET status = 'completed', completed_at = now() WHERE id = $1`, [
        bookingId,
      ]),
    );

    const reportId = await reportLesson(bookingId);
    const uphold = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_uphold_online_lesson_issue($1, $2, 'partial refund') AS r",
      [reportId, 50],
    );
    expect(uphold.error).toBeUndefined();

    const debits = await ledgerDebitsForBooking(bookingId);
    expect(debits).toBeGreaterThan(0);

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const mapped = mapProviderEarningsBookings(payload.bookings);
    const summary = parseProviderEarningsSummary(payload.summary);
    const row = mapped.find((r) => r.id === bookingId);
    expect(row?.provider_ledger_debits).toBe(debits);
    expect(providerEarnedNet(row!)).toBe(Math.round((160 - debits) * 100) / 100);

    const fromList = aggregateProviderEarnings(mapped);
    expect(summary.captured.net).toBe(fromList.captured.net);
    expect(summary.completedCount).toBe(fromList.completedCount);
  });

  it("summary totals match client aggregation for cash and card completions", async () => {
    const card = await seedLifecycleBooking(db, { status: "confirmed" });
    const cardPay = await keepPaymob(card.bookingId);
    await capturePaymob(card.bookingId, cardPay);

    const cash = await seedLifecycleBooking(db, { status: "confirmed" });
    const cashPay = await keepCash(cash.bookingId);
    await captureCashAtVisitEnd(cash.bookingId, cashPay);

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const summary = parseProviderEarningsSummary(payload.summary);
    const fromRows = aggregateProviderEarnings(mapProviderEarningsBookings(payload.bookings));
    expect(summary.captured.net).toBeGreaterThan(0);
    expect(fromRows.captured.net).toBe(summary.captured.net);
    expect(payload.truncated).toBe(false);
  });

  it("supports rollback by dropping and re-applying the migration", async () => {
    await db.exec(`
      DROP FUNCTION IF EXISTS public.provider_earnings_bookings(uuid, integer);
      DROP FUNCTION IF EXISTS public.provider_booking_funding_payment(uuid);
    `);
    await db.exec(
      sanitizeMigrationForPglite(readMigrationFile("20261231190000_provider_earnings_bookings.sql")),
    );
    const again = await rpcPage(IDS.providerUser, IDS.provider);
    expect(again.error).toBeUndefined();
  });
});