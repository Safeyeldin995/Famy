/**
 * Issue #1090 — money held for admin when a lesson stops after it started.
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
  tryAsUser,
} from "./booking-lifecycle.harness";
import { tryAsService } from "./contracts/contract.harness";

let db: PGlite;
const INTEGRATION = 4343;
let nextOrder = 9_200_000;
let nextTxn = 9_600_000;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await tryAsService(
    db,
    "UPDATE public.settings SET value = $1::jsonb WHERE key = 'cancellation_policy'",
    [JSON.stringify({ fee_mode: "fixed", fee_value: 50, free_cancel_hours: 48 })],
  );
  await tryAsUser(
    db,
    IDS.adminUser,
    "SELECT public.admin_adjust_customer_wallet($1, 'credit', 5000, 'held-money top-up', NULL, gen_random_uuid()::text)",
    [IDS.customer],
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function balance(): Promise<number> {
  const r = await tryAsService(
    db,
    "SELECT public.customer_wallet_balance_internal($1::uuid)::text AS b",
    [IDS.customer],
  );
  return Number((r.rows?.[0] as { b: string }).b);
}

async function credits(bookingId: string) {
  return queryRows<{ amount: string; reason: string }>(
    db,
    "SELECT amount::text AS amount, reason FROM public.customer_wallet_entries WHERE booking_id = $1 AND direction = 'credit'",
    [bookingId],
  );
}

async function captureCard(bookingId: string): Promise<{ paymentId: string; amount: number }> {
  const { paymobId } = await seedPaymentsForBooking(db, bookingId);
  const orderId = nextOrder++;
  const bound = await tryAsService(
    db,
    `UPDATE public.payments SET payment_method_type = 'online', payment_method_code = 'paymob', method = 'paymob',
       paymob_order_id = $2, paymob_integration_id = $3, currency = 'EGP'
     WHERE id = $1 RETURNING amount::text AS amount`,
    [paymobId, orderId, INTEGRATION],
  );
  const amount = Number((bound.rows?.[0] as { amount: string }).amount);
  const hook = await tryAsService(
    db,
    "SELECT public.paymob_apply_transaction_webhook($1::bigint, $2::bigint, $3::bigint, 'EGP', true, false, $4::bigint, 'ref', '{}'::jsonb)",
    [nextTxn++, orderId, INTEGRATION, Math.round(amount * 100)],
  );
  expect(hook.error).toBeUndefined();
  expect(await paymentStatus(db, paymobId)).toBe("captured");
  return { paymentId: paymobId, amount };
}

async function inHomeConfirmedAtStartOffset(minutes: number): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings
       SET start_at = now() + ($2::text || ' minutes')::interval,
           end_at = now() + ($2::text || ' minutes')::interval + interval '2 hours',
           service_mode = 'in_person'
       WHERE id = $1`,
      [bookingId, String(minutes)],
    ),
  );
  return bookingId;
}

async function openHolds(bookingId?: string) {
  const sql = bookingId
    ? `SELECT id, booking_id, status::text AS status, source FROM public.booking_admin_money_holds WHERE booking_id = $1`
    : `SELECT id, booking_id, status::text AS status, source FROM public.booking_admin_money_holds`;
  return queryRows<{ id: string; booking_id: string; status: string; source: string }>(
    db,
    sql,
    bookingId ? [bookingId] : [],
  );
}

const cancel = async (user: string, bookingId: string) => {
  const reason =
    user === IDS.providerUser
      ? await cancellationReasonFor(db, "provider", ["confirmed"])
      : await cancellationReasonFor(db, "customer", ["confirmed"]);
  return tryAsUser(db, user, "SELECT public.cancel_booking($1::uuid, $2::uuid, NULL) AS id", [
    bookingId,
    reason,
  ]);
};

const decide = (
  holdId: string,
  outcome: "customer" | "provider" | "split",
  customerAmount: number | null,
  providerAmount: number | null,
  key: string,
  user = IDS.adminUser,
) =>
  tryAsUser(
    db,
    user,
    `SELECT public.admin_decide_booking_held_money($1::uuid, $2, $3::numeric, $4::numeric, $5, $6) AS r`,
    [holdId, outcome, customerAmount, providerAmount, "contract decision", key],
  );

describe("booking_service_started", () => {
  it("is true one minute after start_at for in-home", async () => {
    const id = await inHomeConfirmedAtStartOffset(-1);
    const r = await tryAsService(db, "SELECT public.booking_service_started($1::uuid) AS s", [id]);
    expect(r.error).toBeUndefined();
    expect(r.rows?.[0]?.s).toBe(true);
  });

  it("is false one minute before start_at for in-home", async () => {
    const id = await inHomeConfirmedAtStartOffset(1);
    const r = await tryAsService(db, "SELECT public.booking_service_started($1::uuid) AS s", [id]);
    expect(r.error).toBeUndefined();
    expect(r.rows?.[0]?.s).toBe(false);
  });
});

describe("cancel before start refunds to wallet (all payment methods)", () => {
  it("returns card-paid in-home amount minus fee when still before start", async () => {
    const bookingId = await inHomeConfirmedAtStartOffset(60);
    const { amount } = await captureCard(bookingId);
    const before = await balance();
    expect((await cancel(IDS.customer, bookingId)).error).toBeUndefined();
    const rows = await credits(bookingId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.reason).toBe("customer_cancelled_refund");
    expect(Number(rows[0]!.amount)).toBeCloseTo(amount - 50, 2);
    expect(await balance()).toBeCloseTo(before + amount - 50, 2);
    expect(await openHolds(bookingId)).toHaveLength(0);
  });
});

describe("cancel after start holds money", () => {
  it("does not credit the wallet when in-home customer cancels after start", async () => {
    const bookingId = await inHomeConfirmedAtStartOffset(-1);
    await captureCard(bookingId);
    const before = await balance();
    expect((await cancel(IDS.customer, bookingId)).error).toBeUndefined();
    expect(await credits(bookingId)).toHaveLength(0);
    expect(await balance()).toBeCloseTo(before, 2);
    const holds = await openHolds(bookingId);
    expect(holds).toHaveLength(1);
    expect(holds[0]!.status).toBe("open");
  });

  it("does not credit the wallet when in-home provider cancels after start", async () => {
    const bookingId = await inHomeConfirmedAtStartOffset(-1);
    await captureCard(bookingId);
    expect((await cancel(IDS.providerUser, bookingId)).error).toBeUndefined();
    expect(await credits(bookingId)).toHaveLength(0);
    expect((await openHolds(bookingId)).length).toBeGreaterThan(0);
  });
});

describe("admin_decide_booking_held_money", () => {
  async function cancelledAfterStartWithHold(): Promise<{
    bookingId: string;
    holdId: string;
    amount: number;
  }> {
    const bookingId = await inHomeConfirmedAtStartOffset(-1);
    const { amount } = await captureCard(bookingId);
    expect((await cancel(IDS.customer, bookingId)).error).toBeUndefined();
    const holds = await openHolds(bookingId);
    expect(holds[0]).toBeTruthy();
    return { bookingId, holdId: holds[0]!.id, amount };
  }

  it("pays all held money to the customer wallet once", async () => {
    const { bookingId, holdId, amount } = await cancelledAfterStartWithHold();
    const before = await balance();
    expect(
      (await decide(holdId, "customer", amount, null, "k-customer-all")).error,
    ).toBeUndefined();
    expect(
      (await decide(holdId, "customer", amount, null, "k-customer-all")).rows?.[0]?.r,
    ).toMatchObject({
      replayed: true,
    });
    expect(Number((await credits(bookingId))[0]!.amount)).toBeCloseTo(amount, 2);
    expect(await balance()).toBeCloseTo(before + amount, 2);
    expect((await openHolds(bookingId))[0]?.status).toBe("resolved");
  });

  it("refuses a second decision with a different key", async () => {
    const { holdId, amount } = await cancelledAfterStartWithHold();
    expect((await decide(holdId, "customer", amount, null, "k1")).error).toBeUndefined();
    expect((await decide(holdId, "provider", null, amount, "k2")).error).toMatch(
      /already resolved|HELD_MONEY_ALREADY/,
    );
  });

  it("refuses amounts above what was paid", async () => {
    const { holdId, amount } = await cancelledAfterStartWithHold();
    expect((await decide(holdId, "split", amount, amount + 1, "k-high")).error).toMatch(
      /too high|HELD_MONEY_TOO_HIGH|SPLIT_MUST_EQUAL/i,
    );
  });

  it("settles a split when parts equal the held amount", async () => {
    const { bookingId, holdId, amount } = await cancelledAfterStartWithHold();
    const customerPart = 120;
    const providerPart = amount - customerPart;
    expect(providerPart + customerPart).toBeCloseTo(amount, 2);
    expect(
      (await decide(holdId, "split", customerPart, providerPart, "k-split")).error,
    ).toBeUndefined();
    expect(Number((await credits(bookingId))[0]!.amount)).toBeCloseTo(customerPart, 2);
    const ledger = await queryRows<{ direction: string; amount: string }>(
      db,
      `SELECT direction, amount::text AS amount FROM public.provider_ledger_entries WHERE booking_id = $1`,
      [bookingId],
    );
    const net =
      ledger.reduce(
        (s, r) => s + (r.direction === "credit" ? Number(r.amount) : -Number(r.amount)),
        0,
      ) + customerPart;
    expect(net).toBeGreaterThan(0);
  });
});

describe("manual transfer captured after post-start cancel", () => {
  it("opens an admin money hold when an admin confirms the receipt after cancel", async () => {
    const bookingId = await inHomeConfirmedAtStartOffset(-30);
    const amount = (
      await queryRows<{ total: string }>(
        db,
        "SELECT price_total::text AS total FROM public.bookings WHERE id = $1",
        [bookingId],
      )
    )[0]!.total;
    const paymentId = randomUUID();
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.payments (id, booking_id, customer_id, amount, status, payment_method_id, proof_path, metadata, payment_method_type, payment_method_code)
         SELECT $1::uuid, $2::uuid, b.customer_id, b.price_total, 'pending_review', m.id, 'receipts/' || $1 || '.jpg', '{}'::jsonb, 'manual_transfer', 'instapay'
         FROM public.bookings b
         JOIN public.payment_methods m ON m.code = 'instapay'
         WHERE b.id = $2`,
        [paymentId, bookingId],
      ),
    );
    expect((await cancel(IDS.customer, bookingId)).error).toBeUndefined();
    const beforeHolds = await openHolds(bookingId);
    expect(beforeHolds.length).toBe(0);
    const cap = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.provider_review_manual_payment($1::uuid, 'capture') AS payload",
      [paymentId],
    );
    expect(cap.error).toBeUndefined();
    const afterHolds = await openHolds(bookingId);
    expect(afterHolds.length).toBe(1);
    expect(await paymentStatus(db, paymentId)).toBe("captured");
    expect(Number(amount)).toBeGreaterThan(0);
  });
});

describe("admin_resolve_online_session_review", () => {
  it("refuses dismiss while captured money is still pending a hold decision", async () => {
    const bookingId = await inHomeConfirmedAtStartOffset(-60);
    await captureCard(bookingId);
    const reviewId = randomUUID();
    await tryAsService(
      db,
      `INSERT INTO public.online_session_admin_reviews (id, booking_id, reason, status)
       VALUES ($1, $2, 'test: admin_review_overlap', 'open')`,
      [reviewId, bookingId],
    );
    await tryAsService(
      db,
      "SELECT public.ensure_booking_admin_money_hold($1::uuid, 'attendance_review', $2::uuid)",
      [bookingId, reviewId],
    );
    const dismiss = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_online_session_review($1::uuid, 'dismissed')",
      [reviewId],
    );
    expect(dismiss.error).toMatch(/HELD_MONEY_DECISION_REQUIRED|money decision/i);
  });
});
