import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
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
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

/** 20261210170000_tutor_funded_refunds_promo_subsidy.sql */
const MIGRATION = "20261210170000_tutor_funded_refunds_promo_subsidy.sql";

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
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

async function rerunMigration() {
  await db.exec(sanitizeMigrationForPglite(readMigrationFile(MIGRATION)));
}

// ---------------------------------------------------------------------------
// Online lesson helpers (same fixture as launch-money-guards.test.ts)
// ---------------------------------------------------------------------------
async function makeOnline(bookingId: string, endsAt: Date) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings
    SET service_mode = 'online',
        start_at = timestamptz '${endsAt.toISOString()}' - interval '1 hour',
        end_at = timestamptz '${endsAt.toISOString()}',
        online_session_outcome = NULL,
        price_total = 200,
        price_provider_net = 160
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function seedCapturedPaymob(bookingId: string): Promise<string> {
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

async function paidOnlineLesson(): Promise<{ bookingId: string; paymentId: string }> {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  await makeOnline(bookingId, new Date(Date.now() - 10 * 60_000));
  const paymentId = await seedCapturedPaymob(bookingId);
  return { bookingId, paymentId };
}

async function completeAsSystem(bookingId: string) {
  await asServiceRole(db, () =>
    db.query(
      "UPDATE public.bookings SET status = 'completed', completed_at = now() WHERE id = $1",
      [bookingId],
    ),
  );
}

async function report(bookingId: string, userId: string = IDS.customer): Promise<string> {
  const r = await tryAsUser(
    db,
    userId,
    "SELECT public.report_online_lesson_issue($1, 'absence', $2) AS id",
    [bookingId, "The tutor did not join the lesson at all."],
  );
  expect(r.error).toBeUndefined();
  return r.rows?.[0]?.id as string;
}

function uphold(reportId: string, amount: number, userId: string = IDS.adminUser) {
  return tryAsUser(
    db,
    userId,
    "SELECT public.admin_uphold_online_lesson_issue($1, $2, 'Tutor did not attend.') AS r",
    [reportId, amount],
  );
}

async function held(bookingId: string): Promise<boolean> {
  const rows = await queryRows<{ h: boolean }>(
    db,
    "SELECT provider_payout_held AS h FROM public.bookings WHERE id = $1",
    [bookingId],
  );
  return rows[0]!.h;
}

/** Signed provider ledger total for a booking (+ Famy owes the provider). */
async function ledgerNet(bookingId: string): Promise<number> {
  const rows = await queryRows<{ s: string }>(
    db,
    `SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::text AS s
     FROM public.provider_ledger_entries WHERE booking_id = $1`,
    [bookingId],
  );
  return Number(rows[0]!.s);
}

async function ledgerCount(bookingId: string, kind: string, direction: string, notePrefix: string) {
  const rows = await queryRows<{ n: string }>(
    db,
    `SELECT count(*)::text AS n FROM public.provider_ledger_entries
     WHERE booking_id = $1 AND kind = $2 AND direction = $3 AND COALESCE(note, '') LIKE $4 || '%'`,
    [bookingId, kind, direction, notePrefix],
  );
  return Number(rows[0]!.n);
}

async function walletCredits(bookingId: string): Promise<number> {
  const rows = await queryRows<{ s: string }>(
    db,
    `SELECT COALESCE(SUM(amount), 0)::text AS s FROM public.customer_wallet_entries
     WHERE booking_id = $1 AND direction = 'credit'`,
    [bookingId],
  );
  return Number(rows[0]!.s);
}

async function reportRow(reportId: string) {
  const rows = await queryRows<{
    status: string;
    outcome: string | null;
    refund_amount: string | null;
    provider_debit_amount: string | null;
  }>(
    db,
    `SELECT status, outcome, refund_amount::text, provider_debit_amount::text
     FROM public.online_lesson_issue_reports WHERE id = $1`,
    [reportId],
  );
  return rows[0]!;
}

async function preview(reportId: string) {
  const r = await tryAsUser(
    db,
    IDS.adminUser,
    "SELECT public.admin_online_lesson_uphold_preview($1) AS p",
    [reportId],
  );
  expect(r.error).toBeUndefined();
  return r.rows?.[0]?.p as Record<string, unknown>;
}

describe("admin_uphold_online_lesson_issue: refund comes out of the tutor share", () => {
  it("completed lesson: customer refunded, tutor at share - refund, hold cleared", async () => {
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    expect(await ledgerNet(bookingId)).toBeCloseTo(160, 2);
    const reportId = await report(bookingId);
    expect(await held(bookingId)).toBe(true);
    expect(await ledgerNet(bookingId)).toBeCloseTo(0, 2);

    const r = await uphold(reportId, 120);
    expect(r.error).toBeUndefined();
    expect(r.rows?.[0]?.r).toMatchObject({
      refund_amount: 120,
      provider_debit_amount: 120,
      payout_hold: "released",
      replayed: false,
    });

    expect(await held(bookingId)).toBe(false);
    // Share 160, hold -160, release +160, upheld -120.
    expect(await ledgerNet(bookingId)).toBeCloseTo(40, 2);
    expect(await ledgerCount(bookingId, "adjustment", "debit", "lesson_report_upheld:")).toBe(1);
    expect(await walletCredits(bookingId)).toBeCloseTo(120, 2);
    expect(await reportRow(reportId)).toMatchObject({
      status: "resolved",
      outcome: "upheld",
      refund_amount: "120.00",
      provider_debit_amount: "120.00",
    });
  });

  it("is idempotent: the same call replays, a different amount is refused", async () => {
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const reportId = await report(bookingId);
    expect((await uphold(reportId, 50)).error).toBeUndefined();

    const again = await uphold(reportId, 50);
    expect(again.error).toBeUndefined();
    expect(again.rows?.[0]?.r).toMatchObject({ replayed: true, refund_amount: 50 });
    const other = await uphold(reportId, 60);
    expect(other.ok).toBe(false);
    expect(other.error).toMatch(/WALLET_IDEMPOTENCY_CONFLICT/);

    expect(await walletCredits(bookingId)).toBeCloseTo(50, 2);
    expect(await ledgerCount(bookingId, "adjustment", "debit", "lesson_report_upheld:")).toBe(1);
    expect(await ledgerNet(bookingId)).toBeCloseTo(110, 2);

    // Closing an upheld report with the old RPC is refused.
    const close = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_online_lesson_issue($1, 'rejected', 'late')",
      [reportId],
    );
    expect(close.ok).toBe(false);
  });

  it("caps the refund at what the customer paid minus earlier refunds", async () => {
    const { bookingId, paymentId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const reportId = await report(bookingId);

    const tooHigh = await uphold(reportId, 200.01);
    expect(tooHigh.ok).toBe(false);
    expect(tooHigh.error).toMatch(/WALLET_REFUND_TOO_HIGH/);

    // An earlier goodwill refund of 50 lowers the cap to 150.
    const goodwill = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_refund_booking_to_wallet($1, 50, 'Goodwill', $2)",
      [bookingId, randomUUID()],
    );
    expect(goodwill.error).toBeUndefined();
    expect((await uphold(reportId, 150.01)).error).toMatch(/WALLET_REFUND_TOO_HIGH/);

    const full = await uphold(reportId, 150);
    expect(full.error).toBeUndefined();
    // The tutor deduction never exceeds the tutor share; Famy funds the rest.
    expect(full.rows?.[0]?.r).toMatchObject({ refund_amount: 150, provider_debit_amount: 150 });
    expect(await ledgerNet(bookingId)).toBeCloseTo(10, 2);
    expect(await walletCredits(bookingId)).toBeCloseTo(200, 2);

    const pay = await queryRows<{ t: string; s: string }>(
      db,
      "SELECT metadata->>'wallet_refunded_total' AS t, status::text AS s FROM public.payments WHERE id = $1",
      [paymentId],
    );
    expect(Number(pay[0]!.t)).toBeCloseTo(200, 2);
    expect(pay[0]!.s).toBe("captured");
  });

  it("deducts at most the tutor share when the full price is refunded", async () => {
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const reportId = await report(bookingId);
    const r = await uphold(reportId, 200);
    expect(r.error).toBeUndefined();
    expect(r.rows?.[0]?.r).toMatchObject({ refund_amount: 200, provider_debit_amount: 160 });
    expect(await ledgerNet(bookingId)).toBeCloseTo(0, 2);
    expect(await walletCredits(bookingId)).toBeCloseTo(200, 2);
  });

  it("report filed before completion: share applied on release, then deducted", async () => {
    const { bookingId } = await paidOnlineLesson();
    const reportId = await report(bookingId);
    await completeAsSystem(bookingId);
    expect(await ledgerNet(bookingId)).toBeCloseTo(0, 2);

    expect((await uphold(reportId, 100)).error).toBeUndefined();
    expect(await held(bookingId)).toBe(false);
    expect(await ledgerCount(bookingId, "online_provider_share", "credit", "")).toBe(1);
    expect(await ledgerNet(bookingId)).toBeCloseTo(60, 2);
  });

  it("refuses while another report on the booking is open; works once it is closed", async () => {
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const customerReport = await report(bookingId, IDS.customer);
    const tutorReport = await report(bookingId, IDS.providerUser);

    const r = await uphold(customerReport, 80);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/LESSON_REPORT_OTHER_OPEN/);
    expect((await preview(customerReport)).blocked).toBe("LESSON_REPORT_OTHER_OPEN");
    expect(await reportRow(customerReport)).toMatchObject({ status: "open", outcome: null });
    expect(await walletCredits(bookingId)).toBe(0);

    const close = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_online_lesson_issue($1, 'rejected', 'No issue found.')",
      [tutorReport],
    );
    expect(close.error).toBeUndefined();
    expect(await held(bookingId)).toBe(true);

    const p = await preview(customerReport);
    expect(p).toMatchObject({ blocked: null, mode: "completed" });
    expect(Number(p.max_refundable)).toBeCloseTo(200, 2);
    expect(Number(p.tutor_share_left)).toBeCloseTo(160, 2);

    expect((await uphold(customerReport, 80)).error).toBeUndefined();
    expect(await held(bookingId)).toBe(false);
    expect(await ledgerNet(bookingId)).toBeCloseTo(80, 2);
  });

  it("refuses while a Paymob money flag is open", async () => {
    const { bookingId, paymentId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const reportId = await report(bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.wallet_checkout_adjust', 'on', true);
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments
        SET metadata = COALESCE(metadata, '{}'::jsonb) || '{"capture_shortfall": 10}'::jsonb
        WHERE id = '${paymentId}';
      `),
    );
    const r = await uphold(reportId, 50);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/WALLET_REFUND_BLOCKED:paymob_flag_open/);
    expect((await preview(reportId)).blocked).toBe("WALLET_REFUND_BLOCKED:paymob_flag_open");
    expect(await walletCredits(bookingId)).toBe(0);
  });

  it("preview subtracts earlier upheld deductions from the tutor share", async () => {
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const first = await report(bookingId);
    expect((await uphold(first, 100)).error).toBeUndefined();
    const second = await report(bookingId);
    const p = await preview(second);
    expect(p.blocked).toBeNull();
    expect(Number(p.earlier_tutor_debits)).toBeCloseTo(100, 2);
    expect(Number(p.tutor_share_left)).toBeCloseTo(60, 2);
    expect(Number(p.max_refundable)).toBeCloseTo(100, 2);

    const r = await uphold(second, 100);
    expect(r.error).toBeUndefined();
    expect(r.rows?.[0]?.r).toMatchObject({ provider_debit_amount: 60 });
    expect(await ledgerNet(bookingId)).toBeCloseTo(0, 2);

    const nonAdmin = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.admin_online_lesson_uphold_preview($1)",
      [second],
    );
    expect(nonAdmin.ok).toBe(false);
  });

  it("refuses non-admins, tutor reports and unfinished lessons", async () => {
    const { bookingId } = await paidOnlineLesson();
    const early = await report(bookingId);
    const notDone = await uphold(early, 10);
    expect(notDone.ok).toBe(false);
    expect(notDone.error).toMatch(/LESSON_NOT_COMPLETED/);

    await completeAsSystem(bookingId);
    for (const user of [IDS.customer, IDS.providerUser]) {
      const r = await uphold(early, 10, user);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/Admin authorization required/);
    }
    const anon = await queryRows<{ a: boolean }>(
      db,
      "SELECT has_function_privilege('anon', 'public.admin_uphold_online_lesson_issue(uuid, numeric, text)', 'EXECUTE') AS a",
    );
    expect(anon[0]!.a).toBe(false);

    const tutorReport = await report(bookingId, IDS.providerUser);
    const tutor = await uphold(tutorReport, 10);
    expect(tutor.ok).toBe(false);
    expect(tutor.error).toMatch(/LESSON_REPORT_NOT_CUSTOMER/);

    expect(await walletCredits(bookingId)).toBe(0);
    expect(await ledgerCount(bookingId, "adjustment", "debit", "lesson_report_upheld:")).toBe(0);
    expect(await reportRow(early)).toMatchObject({ status: "open", outcome: null });
  });
});

// ---------------------------------------------------------------------------
// Cash promo subsidy
// ---------------------------------------------------------------------------
async function cashPromoBooking(total: number, net: number, discount: number) {
  const { bookingId } = await seedLifecycleBooking(db);
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings
       SET price_total = $2, price_provider_net = $3, price_discount = $4,
           price_commission_percent = 20, price_commission_amount = 40
       WHERE id = $1`,
      [bookingId, total, net, discount],
    ),
  );
  const { cashId } = await seedPaymentsForBooking(db, bookingId);
  await asServiceRole(db, () =>
    db.query("DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2", [bookingId, cashId]),
  );
  return { bookingId, cashId };
}

async function reapplyShares(bookingId: string) {
  await asServiceRole(db, () =>
    db.query("SELECT public.ledger_apply_booking_shares($1)", [bookingId]),
  );
}

describe("ledger_apply_booking_shares: Famy funds promo discounts on cash bookings", () => {
  it("discount below the provider share: provider credited the gap once", async () => {
    // Net 160; promo took the cash total down to 120.
    const { bookingId } = await cashPromoBooking(120, 160, 120);
    await completeHappyPath(db, bookingId);

    const cashCollected = 120;
    expect(await ledgerCount(bookingId, "cash_collected_platform_share", "debit", "")).toBe(0);
    expect(await ledgerCount(bookingId, "adjustment", "credit", "promo_subsidy:")).toBe(1);
    const subsidy = await queryRows<{ m: string | null; a: string }>(
      db,
      `SELECT payment_method AS m, amount::text AS a FROM public.provider_ledger_entries
       WHERE booking_id = $1 AND note LIKE 'promo_subsidy:%'`,
      [bookingId],
    );
    expect(subsidy[0]).toEqual({ m: null, a: "40.00" });
    // Cash in hand + Famy's credit - commission debit = provider net.
    expect(cashCollected + (await ledgerNet(bookingId))).toBeCloseTo(160, 2);

    await reapplyShares(bookingId);
    await rerunMigration();
    await reapplyShares(bookingId);
    expect(await ledgerCount(bookingId, "adjustment", "credit", "promo_subsidy:")).toBe(1);
    expect(cashCollected + (await ledgerNet(bookingId))).toBeCloseTo(160, 2);
  });

  it("small discount: commission debit only, no subsidy", async () => {
    // Without promo the total would be 250; a 30 discount leaves 220 > net 160.
    const { bookingId } = await cashPromoBooking(220, 160, 30);
    await completeHappyPath(db, bookingId);
    expect(await ledgerCount(bookingId, "adjustment", "credit", "promo_subsidy:")).toBe(0);
    expect(220 + (await ledgerNet(bookingId))).toBeCloseTo(160, 2);
  });

  it("card bookings with a promo still credit the full provider net", async () => {
    const { bookingId } = await seedLifecycleBooking(db);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET price_total = 120, price_provider_net = 160, price_discount = 120
         WHERE id = $1`,
        [bookingId],
      ),
    );
    const { paymobId } = await seedPaymentsForBooking(db, bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        DELETE FROM public.payments WHERE booking_id = '${bookingId}' AND id <> '${paymobId}';
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    await completeHappyPath(db, bookingId);
    expect(await ledgerNet(bookingId)).toBeCloseTo(160, 2);
    expect(await ledgerCount(bookingId, "adjustment", "credit", "promo_subsidy:")).toBe(0);
  });
});
