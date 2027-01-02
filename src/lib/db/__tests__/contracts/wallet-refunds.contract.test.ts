/**
 * Contract: cancellations and refunds to the customer wallet.
 *
 * Latest definitions:
 *   cancel_booking ............................. 20261231193000_booking_money_admin_hold.sql
 *   credit_customer_wallet_customer_cancelled .. 20261231193000_booking_money_admin_hold.sql
 *   credit_customer_wallet_provider_cancelled .. 20261127031500_admin_audit_fixes.sql:1074
 *   admin_refund_booking_to_wallet ............. 20261126170000_admin_wallet_ops.sql:234
 *   admin_record_payment_refund ................ 20261217190000_confirm_receipt_then_refund.sql:722
 *
 * Rule inventory (rule -> test):
 *  cancel_booking
 *   K1 signed-in caller ................................. "rule: cancel needs a signed-in caller"
 *   K2 booking exists ................................... "rule: unknown booking is refused"
 *   K3 only the customer, the provider or an admin ...... "rule: a stranger cannot cancel"
 *   K4 provider/admin only from pending or confirmed;
 *      customer also from on_the_way / arrived .......... "rule: provider cannot cancel after setting off"
 *   K5 reason active, for this role, for this status .... "rule: reason must fit the role and the status"
 *   K6 note when the reason requires one ................ "rule: a reason that needs a note is refused without one"
 *   K7 the cancellation row records role and fee ........ "rule: cancellation is recorded with its fee"
 *   K8 online confirmed: customer and tutor refused from start_at or both joined in the prestart window;
 *      wallet, payment and booking stay the same ......... "rule: online modification closed blocks cancel"
 *   K9 admin can still cancel during the lesson .......... "rule: admin cancel during online lesson"
 *   K10 online pending after start: either side may still cancel ............ "rule: pending online after start"
 *   K11 in-home after end still cancels; money held ...... "rule: in-home late cancel after start holds money"
 *   K12 online cancel enqueues room close; failures do not roll back
 *      .. "rule: online cancel enqueues room close ticket"
 *      .. "rule: room close failure is non-blocking"
 *      .. "rule: room close ticket insert failure is non-blocking"
 *  refunds
 *   R1 customer, free window, in-home wallet-paid: whole amount back to the wallet, once
 *                                                        "rule: free-window customer cancel refunds the wallet once"
 *   R2 customer, late in-home cancel (fee > 0) before start: wallet refund minus fee
 *                                                        "rule: late in-home customer cancel refunds minus the fee before start"
 *   R3 provider cancel: whole held amount back, payment refunded, idempotent
 *                                                        "rule: provider cancel refunds the full card amount once"
 *   R4 credit functions are internal (no client EXECUTE)  "rule: clients cannot call the wallet credit functions"
 *   R5 admin_record_payment_refund refuses money already refunded to the wallet
 *                                                        "rule: no bank refund after a wallet refund"
 *  admin_refund_booking_to_wallet
 *   A1 admin only ....................................... "rule: admin refund needs an admin"
 *   A2 reason, idempotency key, positive amount ......... "rule: admin refund input is validated"
 *   A3 at most the refundable amount .................... "rule: admin refund above the paid amount is refused"
 *   A4 replay with the same key pays once; other amount conflicts
 *                                                        "rule: admin refund is idempotent per key"
 *   A5 nothing left after a full refund ................. "rule: no double refund with a new key"
 *  admin_record_payment_refund
 *   B1 admin only, reference required ................... "rule: bank refund needs an admin and a reference"
 *   B2 only cancelled / no_show bookings ................ "rule: bank refund only for cancelled bookings"
 *   B3 only captured online / transfer money ............ "rule: bank refund only for captured money"
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  cancellationReasonFor,
  asServiceRole,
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
const INTEGRATION = 4343;
let nextOrder = 9_100_000;
let nextTxn = 9_500_000;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  // A real fee inside a 24-hour window, so "free window" and "late" differ.
  await tryAsService(db, "UPDATE public.settings SET value = $1::jsonb WHERE key = 'cancellation_policy'", [
    JSON.stringify({ fee_mode: "fixed", fee_value: 50, free_cancel_hours: 24 }),
  ]);
  await tryAsUser(
    db,
    IDS.adminUser,
    "SELECT public.admin_adjust_customer_wallet($1, 'credit', 5000, 'contract top-up', NULL, gen_random_uuid()::text)",
    [IDS.customer],
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function balance(): Promise<number> {
  const r = await tryAsService(db, "SELECT public.customer_wallet_balance_internal($1::uuid)::text AS b", [IDS.customer]);
  return Number((r.rows?.[0] as { b: string }).b);
}

async function credits(bookingId: string) {
  return queryRows<{ amount: string; reason: string }>(
    db,
    "SELECT amount::text AS amount, reason FROM public.customer_wallet_entries WHERE booking_id = $1 AND direction = 'credit'",
    [bookingId],
  );
}

let farDay = 200;

/**
 * "free" = well outside the free-cancel window, on a day of its own (200+ days
 * ahead) so it never overlaps the next slot seedLifecycleBooking picks (base
 * date + booking count, 10:00-12:00 Cairo). "late" = starts in one hour.
 */
async function bookingStartingIn(when: "free" | "late", status: BookingStatus = "confirmed"): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db, { status });
  const interval = when === "late" ? "1 hour" : `${farDay++} days`;
  await db.query(
    "UPDATE public.bookings SET start_at = now() + $2::interval, end_at = now() + $2::interval + interval '2 hours' WHERE id = $1",
    [bookingId, interval],
  );
  return bookingId;
}

async function payFromWallet(bookingId: string): Promise<{ paymobId: string; spent: number; before: number }> {
  const top = await tryAsUser(
    db,
    IDS.adminUser,
    "SELECT public.admin_adjust_customer_wallet($1, 'credit', 5000, 'contract top-up', NULL, gen_random_uuid()::text)",
    [IDS.customer],
  );
  expect(top.error).toBeUndefined();
  const before = await balance();
  const { paymobId } = await seedPaymentsForBooking(db, bookingId);
  const r = await tryAsUser(db, IDS.customer, "SELECT public.customer_apply_wallet_at_checkout($1::uuid) AS p", [paymobId]);
  expect(r.error).toBeUndefined();
  const p = r.rows?.[0]?.p as { wallet_spent: number; paid_via_wallet_only: boolean };
  expect(p.paid_via_wallet_only).toBe(true);
  return { paymobId, spent: Number(p.wallet_spent), before };
}

async function payByCard(bookingId: string): Promise<{ paymentId: string; amount: number }> {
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

/** Cancelled booking with an admin-confirmed InstaPay receipt (captured money). */
async function cancelledWithConfirmedReceipt(): Promise<{ bookingId: string; paymentId: string; amount: number }> {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  await setBookingStatusAsSystem(db, bookingId, "cancelled");
  const paymentId = randomUUID();
  await tryAsService(
    db,
    `INSERT INTO public.payments (id, booking_id, customer_id, amount, status, payment_method_id, proof_path, metadata)
     SELECT $1::uuid, b.id, b.customer_id, b.price_total, 'pending_review', m.id, 'receipts/' || $1 || '.jpg', '{}'::jsonb
     FROM public.bookings b, public.payment_methods m WHERE b.id = $2 AND m.code = 'instapay'`,
    [paymentId, bookingId],
  );
  const cap = await tryAsUser(db, IDS.adminUser, "SELECT public.provider_review_manual_payment($1::uuid, 'capture')", [
    paymentId,
  ]);
  expect(cap.error).toBeUndefined();
  const amount = Number(
    (await queryRows<{ a: string }>(db, "SELECT amount::text AS a FROM public.payments WHERE id = $1", [paymentId]))[0]!.a,
  );
  return { bookingId, paymentId, amount };
}

const cancel = (user: string, bookingId: string, reasonId: string, note: string | null = null) =>
  tryAsUser(db, user, "SELECT public.cancel_booking($1::uuid, $2::uuid, $3) AS id", [bookingId, reasonId, note]);

const adminRefund = (bookingId: string, amount: number, key: string, note: string | null = "contract refund", user: string = IDS.adminUser) =>
  tryAsUser(db, user, "SELECT public.admin_refund_booking_to_wallet($1::uuid, $2::numeric, $3, $4) AS r", [
    bookingId,
    amount,
    note,
    key,
  ]);

const bankRefund = (paymentId: string, ref: string | null, user: string = IDS.adminUser) =>
  tryAsUser(db, user, "SELECT public.admin_record_payment_refund($1::uuid, $2)", [paymentId, ref]);

describe("cancel_booking guards", () => {
  it("rule: cancel needs a signed-in caller", async () => {
    const id = await bookingStartingIn("free");
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    const r = await tryAsAnon(db, "SELECT public.cancel_booking($1::uuid, $2::uuid, NULL)", [id, reason]);
    expect(r.ok).toBe(false);
  });

  it("rule: unknown booking is refused", async () => {
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    expect((await cancel(IDS.customer, randomUUID(), reason)).error).toMatch(/Booking not found/);
  });

  it("rule: a stranger cannot cancel", async () => {
    const id = await bookingStartingIn("free");
    const reason = await cancellationReasonFor(db, "provider", ["confirmed"]);
    expect((await cancel(IDS.otherProviderUser, id, reason)).error).toMatch(/not authorized/);
  });

  it("rule: provider cannot cancel after setting off", async () => {
    const id = await bookingStartingIn("free", "on_the_way");
    const reason = await cancellationReasonFor(db, "provider", ["confirmed", "on_the_way"]);
    expect((await cancel(IDS.providerUser, id, reason)).error).toMatch(/already progressed/);
  });

  it("rule: reason must fit the role and the status", async () => {
    const id = await bookingStartingIn("free");
    const providerOnly = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.cancellation_reasons WHERE is_active AND actor_type = 'provider' LIMIT 1",
    );
    expect(providerOnly[0]).toBeTruthy();
    expect((await cancel(IDS.customer, id, providerOnly[0]!.id)).error).toMatch(/not available for your role/);
    expect((await cancel(IDS.customer, id, randomUUID())).error).toMatch(/not available/);
    const notForConfirmed = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.cancellation_reasons WHERE is_active AND actor_type IN ('customer', 'any')
         AND NOT ('confirmed'::public.booking_status = ANY(applicable_statuses)) LIMIT 1`,
    );
    if (notForConfirmed[0]) {
      expect((await cancel(IDS.customer, id, notForConfirmed[0].id)).error).toMatch(/does not apply/);
    }
  });

  it("rule: a reason that needs a note is refused without one", async () => {
    const id = await bookingStartingIn("free");
    const needsNote = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.cancellation_reasons WHERE is_active AND requires_note
         AND actor_type IN ('customer', 'any') AND 'confirmed'::public.booking_status = ANY(applicable_statuses) LIMIT 1`,
    );
    expect(needsNote[0]).toBeTruthy();
    expect((await cancel(IDS.customer, id, needsNote[0]!.id, "  ")).error).toMatch(/note is required/);
    expect((await cancel(IDS.customer, id, needsNote[0]!.id, "plans changed")).error).toBeUndefined();
  });

  it("rule: cancellation is recorded with its fee", async () => {
    const id = await bookingStartingIn("free");
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    expect((await cancel(IDS.customer, id, reason)).error).toBeUndefined();
    const row = await queryRows<{ role: string; prev: string; fee: string }>(
      db,
      "SELECT cancelled_by_role AS role, previous_status::text AS prev, cancellation_fee::text AS fee FROM public.booking_cancellations WHERE booking_id = $1",
      [id],
    );
    expect(row).toHaveLength(1);
    expect(row[0]).toMatchObject({ role: "customer", prev: "confirmed" });
    expect(Number(row[0]!.fee)).toBe(0);
  });
});

describe("refunds after a cancel", () => {
  it("rule: free-window customer cancel refunds the wallet once", async () => {
    const id = await bookingStartingIn("free");
    const { spent, before } = await payFromWallet(id);
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    expect((await cancel(IDS.customer, id, reason)).error).toBeUndefined();
    const rows = await credits(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.reason).toBe("customer_cancelled_refund");
    expect(Number(rows[0]!.amount)).toBeCloseTo(spent, 2);
    expect(await balance()).toBeCloseTo(before, 2);
    await tryAsService(db, "SELECT public.credit_customer_wallet_customer_cancelled($1::uuid)", [id]);
    expect(await credits(id)).toHaveLength(1);
  });

  it("rule: late in-home customer cancel refunds minus the fee before start", async () => {
    const id = await bookingStartingIn("late");
    const { spent } = await payFromWallet(id);
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    expect((await cancel(IDS.customer, id, reason)).error).toBeUndefined();
    const fee = await queryRows<{ fee: string }>(
      db,
      "SELECT cancellation_fee::text AS fee FROM public.booking_cancellations WHERE booking_id = $1",
      [id],
    );
    expect(Number(fee[0]!.fee)).toBeGreaterThan(0);
    const rows = await credits(id);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.amount)).toBeCloseTo(spent - Number(fee[0]!.fee), 2);
  });

  it("rule: provider cancel refunds the full card amount once", async () => {
    const id = await bookingStartingIn("free");
    const { paymentId, amount } = await payByCard(id);
    const before = await balance();
    const reason = await cancellationReasonFor(db, "provider", ["confirmed"]);
    expect((await cancel(IDS.providerUser, id, reason)).error).toBeUndefined();
    const rows = await credits(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.reason).toBe("provider_cancelled");
    expect(Number(rows[0]!.amount)).toBeCloseTo(amount, 2);
    expect(await balance()).toBeCloseTo(before + amount, 2);
    expect(await paymentStatus(db, paymentId)).toBe("refunded");
    await tryAsService(db, "SELECT public.credit_customer_wallet_provider_cancelled($1::uuid)", [id]);
    expect(await credits(id)).toHaveLength(1);
    expect(await balance()).toBeCloseTo(before + amount, 2);
  });

  it("rule: clients cannot call the wallet credit functions", async () => {
    const id = await bookingStartingIn("free");
    for (const fn of ["credit_customer_wallet_customer_cancelled", "credit_customer_wallet_provider_cancelled"]) {
      const r = await tryAsUser(db, IDS.customer, `SELECT public.${fn}($1::uuid)`, [id]);
      expect(r.error, fn).toMatch(/permission denied/);
    }
  });

  it("rule: no bank refund after a wallet refund", async () => {
    const id = await bookingStartingIn("free");
    const { paymentId } = await payByCard(id);
    const reason = await cancellationReasonFor(db, "provider", ["confirmed"]);
    expect((await cancel(IDS.providerUser, id, reason)).error).toBeUndefined();
    expect((await bankRefund(paymentId, "BANK-1")).error).toMatch(/already settled via customer wallet|no money to refund/);
  });
});

describe("admin_refund_booking_to_wallet", () => {
  it("rule: admin refund needs an admin", async () => {
    const { bookingId, amount } = await cancelledWithConfirmedReceipt();
    expect((await adminRefund(bookingId, amount, "k1", "x", IDS.customer)).error).toMatch(/Admin required/);
    expect((await adminRefund(bookingId, amount, "k1", "x", IDS.providerUser)).error).toMatch(/Admin required/);
  });

  it("rule: admin refund input is validated", async () => {
    const { bookingId, amount } = await cancelledWithConfirmedReceipt();
    expect((await adminRefund(bookingId, amount, "k", null)).error).toMatch(/WALLET_REASON_REQUIRED/);
    expect((await adminRefund(bookingId, amount, "  ")).error).toMatch(/WALLET_IDEMPOTENCY_KEY_REQUIRED/);
    expect((await adminRefund(bookingId, 0, "k")).error).toMatch(/WALLET_AMOUNT_INVALID/);
    expect((await adminRefund(bookingId, -5, "k")).error).toMatch(/WALLET_AMOUNT_INVALID/);
    expect((await adminRefund(randomUUID(), 10, "k")).error).toMatch(/Booking not found/);
  });

  it("rule: admin refund above the paid amount is refused", async () => {
    const { bookingId, amount } = await cancelledWithConfirmedReceipt();
    expect((await adminRefund(bookingId, amount + 1, "too-much")).error).toMatch(/WALLET_REFUND_TOO_HIGH/);
  });

  it("rule: admin refund is idempotent per key", async () => {
    const { bookingId, amount } = await cancelledWithConfirmedReceipt();
    const before = await balance();
    const first = await adminRefund(bookingId, amount, "same-key");
    expect(first.error).toBeUndefined();
    const replay = await adminRefund(bookingId, amount, "same-key");
    expect(replay.error).toBeUndefined();
    expect((replay.rows?.[0]?.r as { replayed?: boolean }).replayed).toBe(true);
    expect(await balance()).toBeCloseTo(before + amount, 2);
    expect((await adminRefund(bookingId, amount - 1, "same-key")).error).toMatch(/WALLET_IDEMPOTENCY_CONFLICT/);
  });

  it("rule: no double refund with a new key", async () => {
    const { bookingId, amount } = await cancelledWithConfirmedReceipt();
    const before = await balance();
    expect((await adminRefund(bookingId, amount, "first")).error).toBeUndefined();
    const second = await adminRefund(bookingId, amount, "second");
    expect(second.ok).toBe(false);
    expect(second.error).toMatch(/WALLET_REFUND_BLOCKED|WALLET_REFUND_TOO_HIGH/);
    expect(await balance()).toBeCloseTo(before + amount, 2);
  });
});

const MODIFICATION_CLOSED = /ONLINE_LESSON_MODIFICATION_CLOSED/i;

async function setOnlineSlot(
  bookingId: string,
  when: "future" | "in_lesson" | "pending_past_start",
) {
  const body =
    when === "future"
      ? `service_mode = 'online',
           start_at = now() + interval '2 days',
           end_at = now() + interval '2 days' + interval '2 hours',
           status = 'confirmed'`
      : when === "in_lesson"
        ? `service_mode = 'online', status = 'confirmed',
           start_at = now() - interval '20 minutes', end_at = now() + interval '40 minutes'`
        : `service_mode = 'online', status = 'pending',
           start_at = now() - interval '30 minutes', end_at = now() + interval '30 minutes'`;
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings SET ${body} WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function joinBothBeforeStart(bookingId: string) {
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.session_events (booking_id, participant, joined_at, source)
       SELECT id, 'customer', start_at - interval '5 minutes', 'poll'
       FROM public.bookings WHERE id = $1
       UNION ALL
       SELECT id, 'provider', start_at - interval '4 minutes', 'poll'
       FROM public.bookings WHERE id = $1`,
      [bookingId],
    ),
  );
}

const NET_HTTP_POST_STUB = `
CREATE OR REPLACE FUNCTION net.http_post(
  url text,
  body jsonb DEFAULT '{}'::jsonb,
  params jsonb DEFAULT '{}'::jsonb,
  headers jsonb DEFAULT '{}'::jsonb,
  timeout_milliseconds integer DEFAULT 5000
)
RETURNS bigint
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'simulated pg_net failure';
END;
$$;
`;

const NET_HTTP_POST_RESTORE = `
CREATE OR REPLACE FUNCTION net.http_post(
  url text,
  body jsonb DEFAULT '{}'::jsonb,
  params jsonb DEFAULT '{}'::jsonb,
  headers jsonb DEFAULT '{}'::jsonb,
  timeout_milliseconds integer DEFAULT 5000
)
RETURNS bigint
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO net._http_journal (url, headers) VALUES (url, headers::text);
  RETURN 1;
END;
$$;
`;

const BLOCK_ROOM_TICKET_INSERT = `
CREATE OR REPLACE FUNCTION public._contract_block_room_close_ticket_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'contract: ticket insert blocked';
END;
$$;
DROP TRIGGER IF EXISTS contract_block_room_close_ticket ON public.online_session_room_close_tickets;
CREATE TRIGGER contract_block_room_close_ticket
  BEFORE INSERT ON public.online_session_room_close_tickets
  FOR EACH ROW EXECUTE FUNCTION public._contract_block_room_close_ticket_insert();
`;

const UNBLOCK_ROOM_TICKET_INSERT = `
DROP TRIGGER IF EXISTS contract_block_room_close_ticket ON public.online_session_room_close_tickets;
DROP FUNCTION IF EXISTS public._contract_block_room_close_ticket_insert();
`;

describe("online lesson cancel guards (cancel_booking)", () => {
  afterEach(async () => {
    await db.exec(NET_HTTP_POST_RESTORE);
    await db.exec(UNBLOCK_ROOM_TICKET_INSERT);
  });
  it("rule: online modification closed blocks cancel", async () => {
    const id = await bookingStartingIn("free");
    const { paymentId, amount } = await payByCard(id);
    await setOnlineSlot(id, "in_lesson");
    const before = await balance();
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    const r = await cancel(IDS.customer, id, reason);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(MODIFICATION_CLOSED);
    const row = await queryRows<{ status: string }>(
      db,
      "SELECT status::text AS status FROM public.bookings WHERE id = $1",
      [id],
    );
    expect(row[0]?.status).toBe("confirmed");
    expect(await paymentStatus(db, paymentId)).toBe("captured");
    expect(await balance()).toBeCloseTo(before, 2);
    expect(await credits(id)).toHaveLength(0);
    await joinBothBeforeStart(id);
    const r2 = await cancel(IDS.providerUser, id, await cancellationReasonFor(db, "provider", ["confirmed"]));
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(MODIFICATION_CLOSED);
    expect(Number(amount)).toBeGreaterThan(0);
  });

  it("rule: admin cancel during online lesson", async () => {
    const id = await bookingStartingIn("free");
    await setOnlineSlot(id, "in_lesson");
    const adminReason = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.cancellation_reasons
       WHERE is_active AND actor_type IN ('admin', 'any')
         AND 'confirmed'::public.booking_status = ANY(applicable_statuses)
       ORDER BY display_order LIMIT 1`,
    );
    const r = await cancel(IDS.adminUser, id, adminReason[0]!.id, "admin");
    expect(r.error).toBeUndefined();
    const row = await queryRows<{ status: string }>(
      db,
      "SELECT status::text AS status FROM public.bookings WHERE id = $1",
      [id],
    );
    expect(row[0]?.status).toBe("cancelled");
  });

  it("rule: pending online after start", async () => {
    const id = await bookingStartingIn("free", "pending");
    await setOnlineSlot(id, "pending_past_start");
    const customerReason = await cancellationReasonFor(db, "customer", ["pending"]);
    expect((await cancel(IDS.customer, id, customerReason)).error).toBeUndefined();
    const id2 = await bookingStartingIn("free", "pending");
    await setOnlineSlot(id2, "pending_past_start");
    const providerReason = await cancellationReasonFor(db, "provider", ["pending"]);
    expect((await cancel(IDS.providerUser, id2, providerReason)).error).toBeUndefined();
  });

  it("rule: in-home late cancel after start holds money", async () => {
    const id = await bookingStartingIn("free");
    await payFromWallet(id);
    await db.query(
      `UPDATE public.bookings
       SET service_mode = 'in_person',
           start_at = now() - interval '3 hours',
           end_at = now() - interval '1 hour'
       WHERE id = $1`,
      [id],
    );
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    expect((await cancel(IDS.customer, id, reason)).error).toBeUndefined();
    const holds = await queryRows<{ status: string }>(
      db,
      "SELECT status FROM public.booking_admin_money_holds WHERE booking_id = $1",
      [id],
    );
    expect(holds[0]?.status).toBe("open");
    expect(await credits(id)).toHaveLength(0);
  });

  it("rule: online cancel enqueues room close ticket", async () => {
    const id = await bookingStartingIn("free");
    await setOnlineSlot(id, "future");
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    expect((await cancel(IDS.customer, id, reason)).error).toBeUndefined();
    const tickets = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.online_session_room_close_tickets WHERE booking_id = $1`,
      [id],
    );
    expect(Number(tickets[0]?.n)).toBeGreaterThanOrEqual(1);
  });

  it("rule: room close failure is non-blocking", async () => {
    const id = await bookingStartingIn("free");
    await setOnlineSlot(id, "future");
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    await db.exec(NET_HTTP_POST_STUB);
    expect((await cancel(IDS.customer, id, reason)).error).toBeUndefined();
    const row = await queryRows<{ status: string }>(
      db,
      "SELECT status::text AS status FROM public.bookings WHERE id = $1",
      [id],
    );
    expect(row[0]?.status).toBe("cancelled");
  });

  it("rule: room close ticket insert failure is non-blocking", async () => {
    const id = await bookingStartingIn("free");
    await setOnlineSlot(id, "future");
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    await db.exec(BLOCK_ROOM_TICKET_INSERT);
    expect((await cancel(IDS.customer, id, reason)).error).toBeUndefined();
    const row = await queryRows<{ status: string }>(
      db,
      "SELECT status::text AS status FROM public.bookings WHERE id = $1",
      [id],
    );
    expect(row[0]?.status).toBe("cancelled");
    const tickets = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.online_session_room_close_tickets WHERE booking_id = $1`,
      [id],
    );
    expect(Number(tickets[0]?.n)).toBe(0);
  });
});

describe("admin_record_payment_refund", () => {
  it("rule: bank refund needs an admin and a reference", async () => {
    const { paymentId } = await cancelledWithConfirmedReceipt();
    expect((await bankRefund(paymentId, "REF", IDS.customer)).error).toMatch(/Admin required/);
    expect((await bankRefund(paymentId, "  ")).error).toMatch(/reference is required/);
    expect((await bankRefund(randomUUID(), "REF")).error).toMatch(/Payment not found/);
  });

  it("rule: bank refund only for cancelled bookings", async () => {
    const id = await bookingStartingIn("free");
    const { paymentId } = await payByCard(id);
    expect((await bankRefund(paymentId, "REF")).error).toMatch(/only for cancelled or no-show/);
  });

  it("rule: bank refund only for captured money", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const { paymobId } = await seedPaymentsForBooking(db, bookingId);
    await setBookingStatusAsSystem(db, bookingId, "cancelled");
    expect((await bankRefund(paymobId, "REF")).error).toMatch(/no money to refund/);
    const { paymentId } = await cancelledWithConfirmedReceipt();
    expect((await bankRefund(paymentId, "REF-OK")).error).toBeUndefined();
    expect(await paymentStatus(db, paymentId)).toMatch(/refunded/);
    expect((await bankRefund(paymentId, "REF-AGAIN")).error).toMatch(/no money to refund|already/);
  });
});
