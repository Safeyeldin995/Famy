import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { aggregateProviderEarnings, parseProviderEarningsSummary } from "@/lib/earnings/aggregateProviderEarnings";
import {
  mapProviderEarningsBookings,
  type ProviderEarningsPageRpc,
} from "@/lib/earnings/mapProviderEarningsBookings";
import {
  asServiceRole,
  completeHappyPath,
  createBookingLifecycleDb,
  IDS,
  LIFECYCLE_SLOT_END,
  LIFECYCLE_SLOT_START,
  lifecycleBookingBaseDate,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  cancellationReasonFor,
  setBookingStatusAsSystem,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { cairoDatePlusDays } from "./cairo-stable-booking-date";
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

function sumCapturedFromRows(bookings: ReturnType<typeof mapProviderEarningsBookings>) {
  return bookings.reduce((sum, row) => {
    const slice = row.earnings?.slice;
    if (slice !== "earned" && slice !== "cancellation_fee") return sum;
    return sum + Number(row.earnings?.amount ?? 0);
  }, 0);
}

async function sumCapturedAmountsFromSlices(providerId: string) {
  const ids = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.bookings WHERE provider_id = $1`,
    [providerId],
  );
  let total = 0;
  for (const { id } of ids) {
    const s = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_booking_earnings_slice($1::uuid) AS s`,
      [id],
    );
    const slice = s.rows?.[0]?.s as { slice?: string; amount?: number };
    if (slice?.slice === "earned" || slice?.slice === "cancellation_fee") {
      total += Number(slice.amount ?? 0);
    }
  }
  return total;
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

async function capturePaymob(bookingId: string, paymobId: string) {
  await completeHappyPath(db, bookingId);
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
    `),
  );
}

async function captureCashAtVisitEnd(bookingId: string, cashId: string) {
  await completeHappyPath(db, bookingId);
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${cashId}';
    `),
  );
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

async function insertInstapayPayment(bookingId: string) {
  const methods = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.payment_methods WHERE code = 'instapay' LIMIT 1",
  );
  const id = randomUUID();
  await asServiceRole(db, async () => {
    await db.query(
      `INSERT INTO public.payments (
         id, booking_id, customer_id, amount, status, payment_method_id, metadata
       )
       SELECT $1, b.id, b.customer_id, b.price_total, 'pending', $3, '{}'::jsonb
       FROM public.bookings b WHERE b.id = $2`,
      [id, bookingId, methods[0]!.id],
    );
  });
  return id;
}

async function captureInstapay(bookingId: string) {
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now()
      WHERE booking_id = '${bookingId}' AND payment_method_id = (
        SELECT id FROM public.payment_methods WHERE code = 'instapay' LIMIT 1
      );
    `),
  );
}

async function ledgerEarnedNet(bookingId: string) {
  const rows = await queryRows<{ net: string }>(
    db,
    `SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::text AS net
     FROM public.provider_ledger_entries
     WHERE booking_id = $1
       AND kind IN ('online_provider_share', 'cancellation_fee_provider_share')`,
    [bookingId],
  );
  return Number(rows[0]?.net ?? 0);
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

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await asServiceRole(db, () =>
    db.exec(`
      UPDATE public.settings
      SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('ledger_auto_from', (now() - interval '1 day'))
      WHERE key = 'provider_settlement';
      UPDATE public.settings SET value = '{"fee_mode":"fixed","fee_value":50,"free_cancel_hours":2}'::jsonb
      WHERE key = 'cancellation_policy';
    `),
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("provider_earnings_bookings", { concurrent: false }, () => {
  it("does not count a cancelled paid booking as earned", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const paymobId = await keepPaymob(bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      reason,
    ]);

    const captured = await queryRows<{ status: string }>(
      db,
      `SELECT status::text FROM public.payments WHERE booking_id = $1`,
      [bookingId],
    );
    expect(captured[0]?.status).toBe("captured");

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const summary = parseProviderEarningsSummary(payload.summary);
    const rows = mapProviderEarningsBookings(payload.bookings);
    const row = rows.find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("excluded");
    expect(row?.earnings?.amount).toBe(0);
    expect(sumCapturedFromRows(rows.filter((r) => r.id === bookingId))).toBe(0);
    expect(summary.captured.net).toBeCloseTo(sumCapturedFromRows(rows), 2);
  });

  it("counts paid confirmed bookings as upcoming, not earned", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const paymobId = await keepPaymob(bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const summary = parseProviderEarningsSummary(payload.summary);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("upcoming");
    expect(summary.captured.net).toBe(0);
    expect(summary.upcoming.net).toBeGreaterThan(0);
    expect(await ledgerEarnedNet(bookingId)).toBeCloseTo(0, 2);
  });

  it("late cancel credits the provider fee from the ledger", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const paymobId = await keepPaymob(bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    await setBookingStatusAsSystem(db, bookingId, "on_the_way");
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      reason,
    ]);
    await tryAsUser(db, IDS.adminUser, "SELECT public.admin_record_payment_refund($1, $2)", [
      paymobId,
      "late-fee",
    ]);

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("cancellation_fee");
    expect(row?.earnings?.amount).toBeCloseTo(50, 0);
    expect(row?.earnings?.ledger_amount).toBeCloseTo(50, 0);
  });

  it("completed card earnings match the ledger slice totals", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const paymobId = await keepPaymob(bookingId);
    await capturePaymob(bookingId, paymobId);

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("earned");
    const summary = parseProviderEarningsSummary(payload.summary);
    const fromList = aggregateProviderEarnings(mapProviderEarningsBookings(payload.bookings));
    expect(summary.captured.net).toBe(fromList.captured.net);
    expect(row?.earnings?.amount).toBe(row?.earnings?.ledger_amount);
  });

  it("open lesson reports show under_review and are not earned", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await seedCapturedPaymobOnly(bookingId);
    await asServiceRole(db, () =>
      db.query(`UPDATE public.bookings SET status = 'completed', completed_at = now() WHERE id = $1`, [
        bookingId,
      ]),
    );
    await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.report_online_lesson_issue($1, 'absence', $2) AS id",
      [bookingId, "The tutor did not join the lesson at all."],
    );

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const rows = mapProviderEarningsBookings(payload.bookings);
    const row = rows.find((r) => r.id === bookingId);
    const summary = parseProviderEarningsSummary(payload.summary);
    expect(row?.earnings?.slice).toBe("under_review");
    expect(row?.earnings?.amount).toBeGreaterThan(0);
    expect(summary.captured.net).toBeCloseTo(sumCapturedFromRows(rows), 2);
    expect(sumCapturedFromRows(rows.filter((r) => r.id === bookingId))).toBe(0);
  });

  it("partial uphold reduces completed earnings via the ledger", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await seedCapturedPaymobOnly(bookingId);
    await asServiceRole(db, () =>
      db.query(`UPDATE public.bookings SET status = 'completed', completed_at = now() WHERE id = $1`, [
        bookingId,
      ]),
    );
    const report = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.report_online_lesson_issue($1, 'absence', $2) AS id",
      [bookingId, "The tutor did not join the lesson at all."],
    );
    await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_uphold_online_lesson_issue($1, $2, 'partial') AS r",
      [report.rows?.[0]?.id, 50],
    );

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("earned");
    expect(row?.earnings?.amount).toBeLessThan(160);
    expect(row?.earnings?.amount).toBe(row?.earnings?.ledger_amount);
  });

  it("provider cancel after capture is excluded from earned totals", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const paymobId = await keepPaymob(bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    const reason = await cancellationReasonFor(db, "provider", ["confirmed"]);
    await tryAsUser(db, IDS.providerUser, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      reason,
    ]);

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("excluded");
    expect(row?.earnings?.amount).toBe(0);
    expect(row?.earnings?.ledger_amount ?? 0).toBe(0);
  });

  it("completed InstaPay earnings match the provider ledger", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await insertInstapayPayment(bookingId);
    await completeHappyPath(db, bookingId);
    await captureInstapay(bookingId);

    const ledgerNet = await ledgerEarnedNet(bookingId);
    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("earned");
    expect(row?.earnings?.amount).toBeCloseTo(ledgerNet, 2);
    expect(row?.earnings?.ledger_amount).toBeCloseTo(ledgerNet, 2);
  });

  it("provider-absent online session earnings follow the ledger (not full lesson net)", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await seedCapturedPaymobOnly(bookingId);
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.session_events (booking_id, participant, joined_at, left_at)
         SELECT id, 'customer', start_at, end_at FROM public.bookings WHERE id = $1`,
        [bookingId],
      ),
    );
    await asServiceRole(db, () =>
      queryRows(db, "SELECT public.settle_online_session_absence($1, 'provider_absent')", [bookingId]),
    );

    const ledgerNet = await ledgerEarnedNet(bookingId);
    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("excluded");
    expect(row?.earnings?.amount).toBe(0);
    expect(ledgerNet).toBeCloseTo(0, 2);
  });

  it("summary captured net equals rolled-up slice ledger amounts", async () => {
    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const summary = parseProviderEarningsSummary(payload.summary);
    const rows = mapProviderEarningsBookings(payload.bookings);
    const sliceSum = await sumCapturedAmountsFromSlices(IDS.provider);
    expect(summary.captured.net).toBeCloseTo(sliceSum, 1);
    expect(summary.captured.net).toBeCloseTo(sumCapturedFromRows(rows), 2);
  });

  it("future create_booking then backdated complete matches emulator earnings-visual seed", async () => {
    const serviceRows = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.services WHERE slug = 'hourly-babysitting' LIMIT 1`,
    );
    const serviceId = serviceRows[0]!.id;
    const slotDate = cairoDatePlusDays(lifecycleBookingBaseDate(), 25);
    const created = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.create_booking(
         $1::uuid, $2::uuid, $3::uuid,
         ($4::date + $5::time) AT TIME ZONE 'Africa/Cairo',
         ($4::date + $6::time) AT TIME ZONE 'Africa/Cairo',
         gen_random_uuid(), $7::uuid,
         NULL, NULL, '[]'::jsonb, NULL, NULL, NULL, NULL, 'adult_present'
       ) AS result`,
      [
        IDS.provider,
        serviceId,
        IDS.address,
        slotDate,
        LIFECYCLE_SLOT_START,
        LIFECYCLE_SLOT_END,
        IDS.childMember,
      ],
    );
    expect(created.ok, created.error).toBe(true);
    const raw = created.rows?.[0]?.result as { booking_id?: string } | string | undefined;
    const bookingId =
      typeof raw === "string"
        ? (JSON.parse(raw) as { booking_id?: string }).booking_id
        : raw?.booking_id;
    expect(bookingId).toBeTruthy();
    await asServiceRole(db, () =>
      db.query(`UPDATE public.bookings SET status = 'confirmed' WHERE id = $1`, [bookingId!]),
    );
    const paymobId = await keepPaymob(bookingId!);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    await setBookingStatusAsSystem(db, bookingId!, "completed");
    await asServiceRole(db, () =>
      db.exec(`
        UPDATE public.bookings
        SET completed_at = now() - interval '45 days',
            start_at = now() - interval '45 days' - interval '1 hour',
            end_at = now() - interval '45 days'
        WHERE id = '${bookingId}';
        SELECT public.ledger_apply_booking_shares('${bookingId}'::uuid);
      `),
    );

    const payload = parsePage((await rpcPage(IDS.providerUser, IDS.provider)).rows?.[0]?.payload);
    const row = mapProviderEarningsBookings(payload.bookings).find((r) => r.id === bookingId);
    expect(row?.earnings?.slice).toBe("earned");
    expect(payload.summary).toBeTruthy();
  });

  it("supports rollback by dropping and re-applying the migration", async () => {
    await db.exec(`
      DROP FUNCTION IF EXISTS public.provider_earnings_bookings(uuid, integer);
      DROP FUNCTION IF EXISTS public.provider_booking_earnings_slice(uuid);
      DROP FUNCTION IF EXISTS public.provider_booking_funding_payment(uuid);
    `);
    await db.exec(
      sanitizeMigrationForPglite(readMigrationFile("20261231190000_provider_earnings_bookings.sql")),
    );
    const again = await rpcPage(IDS.providerUser, IDS.provider);
    expect(again.error).toBeUndefined();
  });
});