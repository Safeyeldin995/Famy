/**
 * #1090 guards on admin_decide_booking_held_money and refund paths (PO audit A–C, B).
 */
import { randomUUID } from "node:crypto";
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
  setBookingLessonNotStartedYet,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { tryAsService } from "./contracts/contract.harness";

let db: PGlite;
const INTEGRATION = 4343;
let nextOrder = 9_300_000;
let nextTxn = 9_700_000;

async function providerNet() {
  const rows = await queryRows<{ net: string }>(
    db,
    "SELECT net::text AS net FROM public.provider_balance($1)",
    [IDS.provider],
  );
  return Number(rows[0]!.net);
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function makeOnline(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings
    SET service_mode = 'online',
        start_at = now() - interval '2 hours',
        end_at = now() - interval '1 hour',
        online_session_outcome = NULL
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function captureInHome(bookingId: string, total = 500, net = 400) {
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings SET price_total = $2, price_provider_net = $3, price_commission_amount = $4
       WHERE id = $1`,
      [bookingId, total, net, total - net],
    ),
  );
  const { paymobId } = await seedPaymentsForBooking(db, bookingId);
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now(),
        payment_method_type = 'online', payment_method_code = 'paymob'
      WHERE id = '${paymobId}';
    `),
  );
  return { paymobId, total, net };
}

async function captureOnlinePaymob(bookingId: string, total = 500, net = 400) {
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings SET price_total = $2, price_provider_net = $3, price_commission_amount = $4
       WHERE id = $1`,
      [bookingId, total, net, total - net],
    ),
  );
  await asServiceRole(db, () =>
    db.query("DELETE FROM public.payments WHERE booking_id = $1", [bookingId]),
  );
  const method = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.payment_methods WHERE code = 'paymob' LIMIT 1",
  );
  const paymobId = randomUUID();
  const orderId = nextOrder++;
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.payments (
         id, booking_id, customer_id, amount, status, payment_method_id,
         payment_method_type, payment_method_code, method, currency,
         paymob_order_id, paymob_integration_id
       )
       SELECT $1, b.id, b.customer_id, b.price_total, 'pending', $3, 'online', 'paymob', 'paymob', 'EGP',
              $4, $5
       FROM public.bookings b WHERE b.id = $2`,
      [paymobId, bookingId, method[0]!.id, orderId, INTEGRATION],
    ),
  );
  const hook = await tryAsService(
    db,
    "SELECT public.paymob_apply_transaction_webhook($1::bigint, $2::bigint, $3::bigint, 'EGP', true, false, $4::bigint, 'ref', '{}'::jsonb)",
    [nextTxn++, orderId, INTEGRATION, Math.round(total * 100)],
  );
  expect(hook.error).toBeUndefined();
  return { paymobId, total, net };
}

async function holdAfterCustomerCancel(bookingId: string) {
  const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
  await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
    bookingId,
    reason,
  ]);
  const holds = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.booking_admin_money_holds WHERE booking_id = $1 AND status = 'open'",
    [bookingId],
  );
  return holds[0]!.id;
}

const decide = (
  holdId: string,
  outcome: "customer" | "provider" | "split",
  customer: number | null,
  provider: number | null,
  key: string,
) =>
  tryAsUser(
    db,
    IDS.adminUser,
    `SELECT public.admin_decide_booking_held_money($1, $2, $3::numeric, $4::numeric, 'audit test', $5) AS r`,
    [holdId, outcome, customer, provider, key],
  );

describe("A1 provider share credited once (no platform debit)", () => {
  it("credits net share of held amount only when outcome is provider", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '1 hour',
         service_mode = 'in_person' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { paymobId, total, net } = await captureInHome(bookingId, 100, 80);
    expect(await paymentStatus(db, paymobId)).toBe("captured");
    const before = await providerNet();
    const holdId = await holdAfterCustomerCancel(bookingId);
    expect((await decide(holdId, "provider", null, total, "a1-prov")).error).toBeUndefined();
    const after = await providerNet();
    expect(after - before).toBeCloseTo(net, 2);
    const debits = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.provider_ledger_entries
       WHERE booking_id = $1 AND kind = 'cash_collected_platform_share'`,
      [bookingId],
    );
    expect(debits[0]!.n).toBe("0");
  });
});

describe("A2 no double refund paths", () => {
  it("blocks admin_record_payment_refund while hold is open", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { paymobId } = await captureInHome(bookingId);
    const holdId = await holdAfterCustomerCancel(bookingId);
    expect(holdId).toBeTruthy();
    const refund = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_record_payment_refund($1, 'X')",
      [paymobId],
    );
    expect(refund.error).toMatch(/held money pending|held_money|HELD_MONEY/i);
  });

  it("blocks admin_refund_booking_to_wallet while hold is open", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    await captureInHome(bookingId);
    await holdAfterCustomerCancel(bookingId);
    const refund = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_refund_booking_to_wallet($1, 50, 'test', $2)",
      [bookingId, randomUUID()],
    );
    expect(refund.error).toMatch(/held_money|HELD_MONEY|WALLET_REFUND_BLOCKED/i);
  });

  it("blocks ledger_apply_booking_shares after customer-only held-money decision", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { total } = await captureInHome(bookingId, 200, 160);
    const holdId = await holdAfterCustomerCancel(bookingId);
    expect((await decide(holdId, "customer", total, null, "a2-ledger")).error).toBeUndefined();
    await tryAsService(db, "SELECT public.ledger_apply_booking_shares($1::uuid)", [bookingId]);
    const shares = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.provider_ledger_entries
       WHERE booking_id = $1 AND kind = 'online_provider_share'`,
      [bookingId],
    );
    expect(Number(shares[0]!.n)).toBe(0);
  });
});

describe("A3 split must equal held amount", () => {
  it("rejects a split that leaves part of the hold unassigned", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '30 minutes', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { total } = await captureInHome(bookingId, 200, 160);
    const holdId = await holdAfterCustomerCancel(bookingId);
    expect((await decide(holdId, "split", 50, 50, "a3-short")).error).toMatch(
      /HELD_MONEY_SPLIT|equal|held/i,
    );
  });
});

describe("A4 provider net required for provider payout", () => {
  it("refuses provider outcome when price_provider_net is zero", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '30 minutes', end_at = now() + interval '2 hours',
         price_provider_net = 0 WHERE id = $1`,
        [bookingId],
      ),
    );
    await captureInHome(bookingId, 200, 0);
    const holdId = await holdAfterCustomerCancel(bookingId);
    expect((await decide(holdId, "provider", null, 200, "a4-zero")).error).toMatch(
      /HELD_MONEY.*PROVIDER|provider_net/i,
    );
  });
});

describe("B1 admin cancel after start opens a hold", () => {
  it("lists an open hold when admin cancels after lesson start", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '10 minutes', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    await captureInHome(bookingId);
    const adminReason = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.cancellation_reasons WHERE actor_type IN ('admin','any')
       AND 'confirmed' = ANY(applicable_statuses) LIMIT 1`,
    );
    await tryAsUser(db, IDS.adminUser, "SELECT public.cancel_booking($1, $2, 'support')", [
      bookingId,
      adminReason[0]!.id,
    ]);
    const holds = await queryRows<{ source: string }>(
      db,
      "SELECT source FROM public.booking_admin_money_holds WHERE booking_id = $1 AND status = 'open'",
      [bookingId],
    );
    expect(holds.length).toBe(1);
  });
});

describe("B2 report_online_lesson_issue on completed lesson", () => {
  it("does not open an admin money hold (uphold or reject only)", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "completed" });
    await makeOnline(bookingId);
    await captureOnlinePaymob(bookingId);
    const report = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.report_online_lesson_issue($1, 'connection', 'Connection dropped many times during lesson')`,
      [bookingId],
    );
    expect(report.error).toBeUndefined();
    const holds = await queryRows<{ source: string }>(
      db,
      "SELECT source FROM public.booking_admin_money_holds WHERE booking_id = $1 AND status = 'open'",
      [bookingId],
    );
    expect(holds).toHaveLength(0);
    const held = await queryRows<{ v: string }>(
      db,
      "SELECT provider_payout_held::text AS v FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(held[0]!.v).toBe("true");
  });

  it("opens a lesson_report hold when the lesson is not completed yet", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '20 minutes', end_at = now() + interval '40 minutes' WHERE id = $1`,
        [bookingId],
      ),
    );
    await captureOnlinePaymob(bookingId);
    const report = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.report_online_lesson_issue($1, 'connection', 'Connection dropped many times during lesson')`,
      [bookingId],
    );
    expect(report.error).toBeUndefined();
    const holds = await queryRows<{ source: string }>(
      db,
      "SELECT source FROM public.booking_admin_money_holds WHERE booking_id = $1 AND status = 'open'",
      [bookingId],
    );
    expect(holds.some((h) => h.source === "lesson_report")).toBe(true);
  });
});

describe("lesson_report hold sync with uphold", () => {
  it("clears held_money_pending when admin upholds a completed-lesson report", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "completed" });
    await makeOnline(bookingId);
    const { paymobId, total } = await captureOnlinePaymob(bookingId);
    const report = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.report_online_lesson_issue($1, 'connection', 'Connection dropped many times during lesson')`,
      [bookingId],
    );
    expect(report.error).toBeUndefined();
    const reportRows = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.online_lesson_issue_reports WHERE booking_id = $1 AND status = 'open'",
      [bookingId],
    );
    const reportId = reportRows[0]!.id;
    const uphold = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_uphold_online_lesson_issue($1, $2, 'uptest note for uphold sync')`,
      [reportId, Math.min(50, total * 0.5)],
    );
    expect(uphold.error).toBeUndefined();
    const holds = await queryRows<{ status: string }>(
      db,
      "SELECT status FROM public.booking_admin_money_holds WHERE booking_id = $1 AND source = 'lesson_report'",
      [bookingId],
    );
    expect(holds).toHaveLength(0);
    const pending = await queryRows<{ v: string }>(
      db,
      "SELECT metadata->>'held_money_pending' AS v FROM public.payments WHERE id = $1",
      [paymobId],
    );
    expect(pending[0]?.v).not.toBe("true");
  });

  it("closes the lesson_report money hold when admin upholds after the hold opened mid-lesson", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '45 minutes', end_at = now() + interval '15 minutes' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { total } = await captureOnlinePaymob(bookingId);
    await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.report_online_lesson_issue($1, 'connection', 'Connection dropped many times during lesson')`,
      [bookingId],
    );
    const holdOpen = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.booking_admin_money_holds WHERE booking_id = $1 AND source = 'lesson_report' AND status = 'open'",
      [bookingId],
    );
    expect(holdOpen.length).toBe(1);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET status = 'completed', end_at = now() - interval '5 minutes' WHERE id = $1`,
        [bookingId],
      ),
    );
    const reportId = (
      await queryRows<{ id: string }>(
        db,
        "SELECT id FROM public.online_lesson_issue_reports WHERE booking_id = $1 AND status = 'open'",
        [bookingId],
      )
    )[0]!.id;
    const uphold = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_uphold_online_lesson_issue($1, $2, 'uptest note for open hold')`,
      [reportId, Math.min(50, total * 0.5)],
    );
    expect(uphold.error).toBeUndefined();
    const holds = await queryRows<{ status: string }>(
      db,
      "SELECT status FROM public.booking_admin_money_holds WHERE booking_id = $1 AND source = 'lesson_report'",
      [bookingId],
    );
    expect(holds.every((h) => h.status === "resolved")).toBe(true);
  });
});

describe("lesson report resolved pays provider like rejected", () => {
  it("syncs provider outcome on the admin money hold row", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '50 minutes', end_at = now() + interval '10 minutes' WHERE id = $1`,
        [bookingId],
      ),
    );
    await captureOnlinePaymob(bookingId);
    await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.report_online_lesson_issue($1, 'connection', 'Dropped connection during lesson')`,
      [bookingId],
    );
    const reportId = (
      await queryRows<{ id: string }>(
        db,
        "SELECT id FROM public.online_lesson_issue_reports WHERE booking_id = $1",
        [bookingId],
      )
    )[0]!.id;
    expect(
      (
        await tryAsUser(
          db,
          IDS.adminUser,
          `SELECT public.admin_resolve_online_lesson_issue($1, 'resolved', 'Provider share is correct after review')`,
          [reportId],
        )
      ).error,
    ).toBeUndefined();
    const hold = await queryRows<{ outcome: string; status: string }>(
      db,
      `SELECT outcome, status::text AS status FROM public.booking_admin_money_holds
       WHERE booking_id = $1 AND source = 'lesson_report' ORDER BY created_at DESC LIMIT 1`,
      [bookingId],
    );
    expect(hold[0]!.status).toBe("resolved");
    expect(hold[0]!.outcome).toBe("provider");
  });
});

async function seedOpenCarriedFee(amount = 30) {
  await db.query(
    "UPDATE public.customer_debts SET status = 'waived', carried_booking_id = NULL WHERE customer_id = $1 AND status = 'open'",
    [IDS.customer],
  );
  const { bookingId: oldBookingId } = await seedLifecycleBooking(db, { status: "cancelled" });
  await db.query(
    `INSERT INTO public.customer_debts (id, customer_id, booking_id, provider_id, kind, amount)
     VALUES ($1, $2, $3, $4, 'late_cancellation', $5)`,
    [randomUUID(), IDS.customer, oldBookingId, IDS.provider, amount],
  );
}

describe("carried fees settle before split", () => {
  it("provider outcome credits exactly price_provider_net when carried fees are in the hold", async () => {
    await seedOpenCarriedFee(30);
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '2 hours',
         price_total = 200, price_provider_net = 160, price_commission_amount = 40 WHERE id = $1`,
        [bookingId],
      ),
    );
    const carriedRow = await queryRows<{ c: string }>(
      db,
      "SELECT carried_fees_amount::text AS c FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(Number(carriedRow[0]!.c)).toBe(30);
    const { paymobId, net } = await captureInHome(bookingId, 200, 160);
    const paid = await queryRows<{ a: string }>(
      db,
      "SELECT amount::text AS a FROM public.payments WHERE id = $1",
      [paymobId],
    );
    expect(Number(paid[0]!.a)).toBe(230);
    const decidable = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.booking_admin_decidable_amount($1)::text AS a",
      [bookingId],
    );
    expect(Number((decidable.rows?.[0] as { a: string }).a)).toBeCloseTo(200, 2);
    const holdId = await holdAfterCustomerCancel(bookingId);
    const before = await providerNet();
    expect((await decide(holdId, "provider", null, null, "carried-prov")).error).toBeUndefined();
    const share = await queryRows<{ kind: string; amount: string }>(
      db,
      `SELECT kind, amount::text AS amount FROM public.provider_ledger_entries
       WHERE booking_id = $1 AND kind = 'online_provider_share'`,
      [bookingId],
    );
    expect(share).toEqual([{ kind: "online_provider_share", amount: "160.00" }]);
    expect((await providerNet()) - before).toBeGreaterThanOrEqual(net);
  });
});

describe("booking_admin_decidable_amount permission", () => {
  it("refuses non-admin callers", async () => {
    const { bookingId } = await seedLifecycleBooking(db);
    const r = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.booking_admin_decidable_amount($1)",
      [bookingId],
    );
    expect(r.error).toMatch(/Admin required/i);
  });
});

describe("C admin notification on hold open", () => {
  it("inserts an admin-facing notification when a hold opens", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '5 minutes', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    await captureInHome(bookingId);
    await holdAfterCustomerCancel(bookingId);
    const notes = await queryRows<{ type: string }>(
      db,
      `SELECT type FROM public.notifications WHERE booking_id = $1 AND type = 'booking_money_hold'`,
      [bookingId],
    );
    expect(notes.length).toBeGreaterThan(0);
  });
});
