import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  asServiceRole,
  bookingStatus,
  cancellationReasonFor,
  completeHappyPath,
  createBookingLifecycleDb,
  IDS,
  lifecycleBookingBaseDate,
  LIFECYCLE_SLOT_END,
  LIFECYCLE_SLOT_START,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  tryAsUser,
  updateBookingStatus,
} from "./booking-lifecycle.harness";
import { cairoDatePlusDays } from "./cairo-stable-booking-date";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

/**
 * 20261212200000_round7_wallet_cash_promo:
 * 1) wallet used at checkout on a cash booking is credited to the provider on
 *    completion (once), and given back to the customer (once) when the booking
 *    ends cancelled through a no-show or dispute resolution, never both;
 * 2) a promo code of a booking that never happened is released, and
 *    first_booking_only ignores such bookings;
 * 3) expire_unpaid_confirmed_bookings re-checks payment after locking.
 */
const MIGRATION = "20261212200000_round7_wallet_cash_promo.sql";

let db: PGlite;
let serviceId: string;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  // Replaying the migration on top of itself must succeed (idempotent).
  await rerunMigration();
  ({ serviceId } = await seedLifecycleBooking(db));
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
// Wallet helpers
// ---------------------------------------------------------------------------
async function walletAvailable(customerId: string = IDS.customer): Promise<number> {
  const r = await tryAsUser(
    db,
    customerId,
    "SELECT available_amount::text AS a FROM public.customer_wallet_balances()",
  );
  expect(r.error).toBeUndefined();
  return Number(r.rows?.[0]?.a ?? 0);
}

/** Moves the customer's available balance to exactly `amount` (admin adjustment). */
async function setWallet(amount: number) {
  const diff = Math.round((amount - (await walletAvailable())) * 100) / 100;
  if (diff === 0) return;
  const r = await tryAsUser(
    db,
    IDS.adminUser,
    "SELECT public.admin_adjust_customer_wallet($1, $2, $3, 'round 7 test balance', NULL, gen_random_uuid()::text)",
    [IDS.customer, diff > 0 ? "credit" : "debit", Math.abs(diff)],
  );
  expect(r.error).toBeUndefined();
  expect(await walletAvailable()).toBeCloseTo(amount, 2);
}

/** Cash booking with only its cash payment row; total and provider net set. */
async function cashBooking(total: number, net: number) {
  const { bookingId } = await seedLifecycleBooking(db);
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings
       SET price_total = $2, price_provider_net = $3, price_discount = 0
       WHERE id = $1`,
      [bookingId, total, net],
    ),
  );
  const { cashId } = await seedPaymentsForBooking(db, bookingId);
  await asServiceRole(db, () =>
    db.query("DELETE FROM public.payments WHERE booking_id = $1 AND id <> $2", [bookingId, cashId]),
  );
  return { bookingId, cashId };
}

async function applyWallet(paymentId: string) {
  const r = await tryAsUser(
    db,
    IDS.customer,
    "SELECT public.customer_apply_wallet_at_checkout($1::uuid) AS p",
    [paymentId],
  );
  expect(r.error).toBeUndefined();
  return r.rows?.[0]?.p as {
    wallet_spent: number;
    card_amount: number;
    paid_via_wallet_only: boolean;
  };
}

async function payment(paymentId: string) {
  const rows = await queryRows<{ status: string; amount: string; type: string | null }>(
    db,
    `SELECT status::text, amount::text, payment_method_type AS type FROM public.payments WHERE id = $1`,
    [paymentId],
  );
  return rows[0]!;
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

async function walletLedgerCredits(bookingId: string) {
  return queryRows<{ amount: string; key: string | null }>(
    db,
    `SELECT amount::text, idempotency_key AS key FROM public.provider_ledger_entries
     WHERE booking_id = $1 AND kind = 'adjustment' AND direction = 'credit'
       AND note = 'wallet_checkout:' || $1::text`,
    [bookingId],
  );
}

async function walletReleases(paymentId: string) {
  return queryRows<{ amount: string }>(
    db,
    `SELECT amount::text FROM public.customer_wallet_entries
     WHERE idempotency_key = $1 AND direction = 'credit'`,
    [`checkout_release:${paymentId}`],
  );
}

async function reapplyShares(bookingId: string) {
  await asServiceRole(db, () =>
    db.query("SELECT public.ledger_apply_booking_shares($1)", [bookingId]),
  );
}

async function restoreWallet(bookingId: string) {
  await asServiceRole(db, () =>
    db.query("SELECT public.restore_customer_wallet_checkout_debit($1)", [bookingId]),
  );
}

async function customerRelease(bookingId: string) {
  return tryAsUser(db, IDS.customer, "SELECT public.customer_release_booking_checkout_wallet($1)", [
    bookingId,
  ]);
}

describe("cash booking paid partly or fully from the wallet", () => {
  it("credits the provider the wallet part once: 70 cash - 15 + 30 = 85", async () => {
    await setWallet(30);
    const { bookingId, cashId } = await cashBooking(100, 85);
    const applied = await applyWallet(cashId);
    expect(Number(applied.wallet_spent)).toBe(30);
    expect(await payment(cashId)).toMatchObject({
      status: "pending",
      amount: "70.00",
      type: "cash",
    });

    await completeHappyPath(db, bookingId);
    const credits = await walletLedgerCredits(bookingId);
    expect(credits).toEqual([{ amount: "30.00", key: `wallet_checkout:${bookingId}` }]);
    const cashCollected = 70;
    expect(cashCollected + (await ledgerNet(bookingId))).toBeCloseTo(85, 2);

    // Re-running the ledger or the migration never credits twice.
    await reapplyShares(bookingId);
    await rerunMigration();
    await reapplyShares(bookingId);
    expect(await walletLedgerCredits(bookingId)).toHaveLength(1);
    expect(cashCollected + (await ledgerNet(bookingId))).toBeCloseTo(85, 2);

    // The completed booking's wallet part never goes back to the customer.
    await restoreWallet(bookingId);
    expect(await walletReleases(cashId)).toEqual([]);
    expect(await walletAvailable()).toBeCloseTo(0, 2);
  });

  it("wallet covers the whole total: 0 cash collected, provider still ends at net 85", async () => {
    await setWallet(100);
    const { bookingId, cashId } = await cashBooking(100, 85);
    const applied = await applyWallet(cashId);
    expect(applied.paid_via_wallet_only).toBe(true);
    expect(await payment(cashId)).toMatchObject({
      status: "captured",
      amount: "100.00",
      type: "cash",
    });

    await completeHappyPath(db, bookingId);
    expect(await walletLedgerCredits(bookingId)).toEqual([
      { amount: "100.00", key: `wallet_checkout:${bookingId}` },
    ]);
    expect(0 + (await ledgerNet(bookingId))).toBeCloseTo(85, 2);

    await reapplyShares(bookingId);
    await restoreWallet(bookingId);
    expect(await walletLedgerCredits(bookingId)).toHaveLength(1);
    expect(await walletReleases(cashId)).toEqual([]);
  });

  it("wallet-only cash booking cancelled before the visit: wallet comes back once", async () => {
    await setWallet(100);
    const { bookingId, cashId } = await cashBooking(100, 85);
    await applyWallet(cashId);
    expect(await walletAvailable()).toBeCloseTo(0, 2);

    const reason = await cancellationReasonFor(db, "customer", ["pending"]);
    const cancel = await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, 'r7')", [
      bookingId,
      reason,
    ]);
    expect(cancel.error).toBeUndefined();
    expect(await walletReleases(cashId)).toEqual([{ amount: "100.00" }]);
    await restoreWallet(bookingId);
    expect(await walletReleases(cashId)).toHaveLength(1);
    expect(await walletAvailable()).toBeCloseTo(100, 2);
    expect(await walletLedgerCredits(bookingId)).toEqual([]);
  });

  it("no-show resolved as cancelled (provider absent): wallet comes back exactly once", async () => {
    await setWallet(30);
    const { bookingId, cashId } = await cashBooking(100, 85);
    await applyWallet(cashId);
    await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
    await updateBookingStatus(db, IDS.providerUser, bookingId, "on_the_way");
    const report = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.report_no_show($1::uuid, 'provider absent', '{}'::text[]) AS id",
      [bookingId],
    );
    expect(report.error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("no_show");
    expect(await walletAvailable()).toBeCloseTo(0, 2);

    const resolved = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_no_show($1, 'resolved', 'The provider did not come', 'cancelled')",
      [String(report.rows?.[0]?.id)],
    );
    expect(resolved.error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("cancelled");
    expect(await walletReleases(cashId)).toEqual([{ amount: "30.00" }]);

    // Later calls change nothing.
    expect((await customerRelease(bookingId)).error).toBeUndefined();
    await restoreWallet(bookingId);
    expect(await walletReleases(cashId)).toHaveLength(1);
    expect(await walletAvailable()).toBeCloseTo(30, 2);
    expect(await walletLedgerCredits(bookingId)).toEqual([]);
  });

  it("dispute resolved as cancelled: wallet comes back exactly once", async () => {
    await setWallet(30);
    const { bookingId, cashId } = await cashBooking(100, 85);
    await applyWallet(cashId);
    await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
    await updateBookingStatus(db, IDS.providerUser, bookingId, "on_the_way");
    await updateBookingStatus(db, IDS.providerUser, bookingId, "arrived");
    await updateBookingStatus(db, IDS.customer, bookingId, "in_progress");
    const opened = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.open_booking_dispute(
         $1::uuid, 'quality issue', 'Service quality did not match what was agreed for this booking.', '{}'::text[]
       ) AS id`,
      [bookingId],
    );
    expect(opened.error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("disputed");

    const resolved = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_dispute($1::uuid, 'resolved', 'Customer was right', 'cancelled')",
      [String(opened.rows?.[0]?.id)],
    );
    expect(resolved.error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("cancelled");
    expect(await walletReleases(cashId)).toEqual([{ amount: "30.00" }]);

    await restoreWallet(bookingId);
    expect((await customerRelease(bookingId)).error).toBeUndefined();
    expect(await walletReleases(cashId)).toHaveLength(1);
    expect(await walletAvailable()).toBeCloseTo(30, 2);
    expect(await walletLedgerCredits(bookingId)).toEqual([]);
  });

  it("release RPC during a no-show does nothing for cash; resolved completed, the provider gets 85", async () => {
    await setWallet(30);
    const { bookingId, cashId } = await cashBooking(100, 85);
    await applyWallet(cashId);
    await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
    await updateBookingStatus(db, IDS.providerUser, bookingId, "on_the_way");
    const report = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.report_no_show($1::uuid, 'provider absent', '{}'::text[]) AS id",
      [bookingId],
    );
    expect(report.error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("no_show");

    // The customer cannot take the wallet part back while the no-show is open.
    expect((await customerRelease(bookingId)).error).toBeUndefined();
    await restoreWallet(bookingId);
    expect(await walletReleases(cashId)).toEqual([]);
    expect(await walletAvailable()).toBeCloseTo(0, 2);

    const resolved = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_no_show($1, 'rejected', 'The provider was there', 'completed')",
      [String(report.rows?.[0]?.id)],
    );
    expect(resolved.error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("completed");
    await reapplyShares(bookingId);
    expect(await walletLedgerCredits(bookingId)).toEqual([
      { amount: "30.00", key: `wallet_checkout:${bookingId}` },
    ]);
    expect(70 + (await ledgerNet(bookingId))).toBeCloseTo(85, 2);
    // And the customer never gets it back afterwards.
    expect((await customerRelease(bookingId)).ok).toBe(false);
    await restoreWallet(bookingId);
    expect(await walletReleases(cashId)).toEqual([]);
  });

  it("wallet-only cash row: release during a no-show does nothing; resolved cancelled restores once", async () => {
    await setWallet(100);
    const { bookingId, cashId } = await cashBooking(100, 85);
    await applyWallet(cashId);
    expect(await payment(cashId)).toMatchObject({ status: "captured", type: "cash" });
    await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
    await updateBookingStatus(db, IDS.providerUser, bookingId, "on_the_way");
    const report = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.report_no_show($1::uuid, 'provider absent', '{}'::text[]) AS id",
      [bookingId],
    );
    expect(report.error).toBeUndefined();
    expect((await customerRelease(bookingId)).error).toBeUndefined();
    expect(await walletReleases(cashId)).toEqual([]);

    const resolved = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_no_show($1, 'resolved', 'The provider did not come', 'cancelled')",
      [String(report.rows?.[0]?.id)],
    );
    expect(resolved.error).toBeUndefined();
    expect(await walletReleases(cashId)).toEqual([{ amount: "100.00" }]);
    await restoreWallet(bookingId);
    expect(await walletReleases(cashId)).toHaveLength(1);
    expect(await walletAvailable()).toBeCloseTo(100, 2);
    expect(await walletLedgerCredits(bookingId)).toEqual([]);
  });

  it("closing a no-show report needs a booking outcome while the booking is in no_show", async () => {
    await setWallet(30);
    const { bookingId, cashId } = await cashBooking(100, 85);
    await applyWallet(cashId);
    await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
    await updateBookingStatus(db, IDS.providerUser, bookingId, "on_the_way");
    const report = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.report_no_show($1::uuid, 'provider absent', '{}'::text[]) AS id",
      [bookingId],
    );
    expect(report.error).toBeUndefined();
    const reportId = String(report.rows?.[0]?.id);

    for (const status of ["resolved", "rejected"]) {
      const r = await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_resolve_no_show($1, $2, 'Checked', NULL)",
        [reportId, status],
      );
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/booking outcome .* is required/i);
    }
    const reportRow = await queryRows<{ status: string }>(
      db,
      "SELECT status FROM public.no_show_reports WHERE id = $1",
      [reportId],
    );
    expect(reportRow[0]!.status).toBe("open");
    expect(await bookingStatus(db, bookingId)).toBe("no_show");

    // Asking for more information still needs no outcome.
    const info = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_no_show($1, 'info_requested', NULL, NULL)",
      [reportId],
    );
    expect(info.error).toBeUndefined();

    // With an outcome it closes, and the wallet part comes back on cancel.
    const closed = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_resolve_no_show($1, 'resolved', 'The provider did not come', 'cancelled')",
      [reportId],
    );
    expect(closed.error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("cancelled");
    expect(await walletReleases(cashId)).toEqual([{ amount: "30.00" }]);
  });

  it("a rejected card attempt does not refund the wallet part of a live cash booking", async () => {
    await setWallet(30);
    const { bookingId } = await seedLifecycleBooking(db);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET price_total = 100, price_provider_net = 85, price_discount = 0 WHERE id = $1`,
        [bookingId],
      ),
    );
    const { cashId, paymobId } = await seedPaymentsForBooking(db, bookingId);
    await applyWallet(cashId);
    expect(await payment(cashId)).toMatchObject({ status: "pending", amount: "70.00" });
    const orderId = 7_120_000 + Math.floor(Math.random() * 100_000);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.payments
         SET payment_method_type = 'online', payment_method_code = 'paymob', method = 'paymob',
             paymob_order_id = $2, paymob_integration_id = 456, currency = 'EGP', amount = 100
         WHERE id = $1`,
        [paymobId, orderId],
      ),
    );
    const hook = await asServiceRole(db, () =>
      queryRows<{ p: Record<string, unknown> }>(
        db,
        `SELECT public.paymob_apply_transaction_webhook(
           $1::bigint, $2::bigint, 456, 'EGP', false, false, 10000, 'r7-ref', '{}'::jsonb
         ) AS p`,
        [orderId + 1, orderId],
      ),
    );
    expect(hook[0]!.p).toBeDefined();
    expect(await payment(paymobId)).toMatchObject({ status: "rejected" });
    expect(await walletReleases(cashId)).toEqual([]);
    expect(await walletAvailable()).toBeCloseTo(0, 2);

    // Cancelling the booking still gives the wallet part back, once.
    const reason = await cancellationReasonFor(db, "customer", ["pending"]);
    const cancel = await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, 'r7')", [
      bookingId,
      reason,
    ]);
    expect(cancel.error).toBeUndefined();
    expect(await walletReleases(cashId)).toEqual([{ amount: "30.00" }]);
    await restoreWallet(bookingId);
    expect(await walletReleases(cashId)).toHaveLength(1);
    expect(await walletAvailable()).toBeCloseTo(30, 2);
  });
});

// ---------------------------------------------------------------------------
// Promo release
// ---------------------------------------------------------------------------
async function createPromo(
  code: string,
  opts: { firstBookingOnly?: boolean } = {},
): Promise<string> {
  const rows = await asServiceRole(db, () =>
    queryRows<{ id: string }>(
      db,
      `INSERT INTO public.promo_codes (code, discount_type, discount_value, first_booking_only, is_active)
       VALUES ($1, 'fixed', 10, $2, true) RETURNING id`,
      [code, opts.firstBookingOnly ?? false],
    ),
  );
  return rows[0]!.id;
}

async function promoState(promoId: string, bookingId: string) {
  const usage = await queryRows<{ n: number }>(
    db,
    "SELECT usage_count AS n FROM public.promo_codes WHERE id = $1",
    [promoId],
  );
  const redemptions = await queryRows<{ n: number }>(
    db,
    "SELECT count(*)::int AS n FROM public.promo_code_redemptions WHERE booking_id = $1",
    [bookingId],
  );
  return { usage: usage[0]!.n, redemptions: redemptions[0]!.n };
}

/** create_booking with a promo code, same call as seedLifecycleBooking. */
async function bookWithPromo(
  promoId: string,
  who: { customerId: string; addressId: string; memberId: string } = {
    customerId: IDS.customer,
    addressId: IDS.address,
    memberId: IDS.childMember,
  },
): Promise<{ ok: boolean; error?: string; bookingId?: string }> {
  const n = await queryRows<{ n: number }>(
    db,
    "SELECT count(*)::int AS n FROM public.bookings WHERE provider_id = $1",
    [IDS.provider],
  );
  const slotDate = cairoDatePlusDays(lifecycleBookingBaseDate(), n[0]!.n);
  const r = await tryAsUser(
    db,
    who.customerId,
    `SELECT public.create_booking(
       $1::uuid, $2::uuid, $3::uuid,
       ($5::date + $6::time) AT TIME ZONE 'Africa/Cairo',
       ($5::date + $7::time) AT TIME ZONE 'Africa/Cairo',
       gen_random_uuid(), $4::uuid, NULL, $8::uuid, '[]'::jsonb,
       NULL, NULL, NULL, NULL, 'adult_present'
     ) AS result`,
    [
      IDS.provider,
      serviceId,
      who.addressId,
      who.memberId,
      slotDate,
      LIFECYCLE_SLOT_START,
      LIFECYCLE_SLOT_END,
      promoId,
    ],
  );
  if (!r.ok) return { ok: false, error: r.error };
  const result = r.rows?.[0]?.result as { booking_id: string };
  return { ok: true, bookingId: result.booking_id };
}

async function cancelAs(actor: "customer" | "provider", bookingId: string, status: string) {
  const reason = await cancellationReasonFor(db, actor, [status]);
  const user = actor === "customer" ? IDS.customer : IDS.providerUser;
  return tryAsUser(db, user, "SELECT public.cancel_booking($1, $2, 'r7')", [bookingId, reason]);
}

describe("promo codes of bookings that never happened", () => {
  it("provider decline releases the redemption and usage once", async () => {
    const promoId = await createPromo("R7DECLINE");
    const booked = await bookWithPromo(promoId);
    expect(booked.error).toBeUndefined();
    const bookingId = booked.bookingId!;
    expect(await promoState(promoId, bookingId)).toEqual({ usage: 1, redemptions: 1 });

    expect((await cancelAs("provider", bookingId, "pending")).error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("cancelled");
    expect(await promoState(promoId, bookingId)).toEqual({ usage: 0, redemptions: 0 });

    // Idempotent: a re-run or a later sweep does not push usage below 0.
    await rerunMigration();
    await asServiceRole(db, () => db.query("SELECT public.expire_pending_bookings()"));
    expect(await promoState(promoId, bookingId)).toEqual({ usage: 0, redemptions: 0 });
  });

  it("expiry of a pending request releases the promo", async () => {
    const promoId = await createPromo("R7EXPIRE");
    const booked = await bookWithPromo(promoId);
    expect(booked.error).toBeUndefined();
    const bookingId = booked.bookingId!;
    await asServiceRole(db, () =>
      db.query(
        "UPDATE public.bookings SET created_at = now() - interval '13 hours' WHERE id = $1",
        [bookingId],
      ),
    );
    await asServiceRole(db, () => db.query("SELECT public.expire_pending_bookings()"));
    expect(await bookingStatus(db, bookingId)).toBe("cancelled");
    expect(await promoState(promoId, bookingId)).toEqual({ usage: 0, redemptions: 0 });
  });

  it("keeps the redemption when money was captured before the cancel", async () => {
    const promoId = await createPromo("R7PAID");
    const booked = await bookWithPromo(promoId);
    expect(booked.error).toBeUndefined();
    const bookingId = booked.bookingId!;
    const { cashId, paymobId } = await seedPaymentsForBooking(db, bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        DELETE FROM public.payments WHERE id = '${cashId}';
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    expect((await cancelAs("provider", bookingId, "pending")).error).toBeUndefined();
    expect(await bookingStatus(db, bookingId)).toBe("cancelled");
    expect(await promoState(promoId, bookingId)).toEqual({ usage: 1, redemptions: 1 });
  });

  it("first_booking_only ignores a cancelled booking that never had money taken", async () => {
    const customerId = randomUUID();
    const addressId = randomUUID();
    const memberId = randomUUID();
    await db.exec(`
      INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${customerId}', '{"full_name":"Round 7 Customer"}');
      UPDATE public.profiles SET phone = '0101777' || lpad((abs(hashtext(id::text)) % 10000)::text, 4, '0')
      WHERE id = '${customerId}';
      INSERT INTO public.addresses (id, user_id, label, line1, city, lat, lng, is_default)
      VALUES ('${addressId}', '${customerId}', 'home', 'Round 7 address', 'Cairo', 30.05, 31.25, true);
      INSERT INTO public.family_members (id, customer_id, full_name, relationship, date_of_birth, is_active)
      VALUES ('${memberId}', '${customerId}', 'Round 7 Child', 'son', DATE '2020-06-01', true);
    `);
    const who = { customerId, addressId, memberId };
    const promoId = await createPromo("R7FIRST", { firstBookingOnly: true });
    const validate = async () => {
      const r = await tryAsUser(
        db,
        customerId,
        "SELECT public.validate_promo_code('R7FIRST', $1, 1000, NULL) AS v",
        [serviceId],
      );
      expect(r.error).toBeUndefined();
      return r.rows?.[0]?.v as { ok: boolean; reason?: string };
    };
    const listed = async () => {
      const r = await tryAsUser(
        db,
        customerId,
        "SELECT count(*)::int AS n FROM public.get_active_featured_promo_codes() WHERE code = 'R7FIRST'",
      );
      expect(r.error).toBeUndefined();
      return r.rows?.[0]?.n as number;
    };
    await asServiceRole(db, () =>
      db.query("UPDATE public.promo_codes SET is_featured = true WHERE id = $1", [promoId]),
    );

    expect((await validate()).ok).toBe(true);
    const first = await bookWithPromo(promoId, who);
    expect(first.error).toBeUndefined();
    expect(await validate()).toMatchObject({ ok: false, reason: "first_booking_only" });
    expect(await listed()).toBe(0);

    // The customer cancels before paying: the booking does not count.
    const reason = await cancellationReasonFor(db, "customer", ["pending"]);
    const cancel = await tryAsUser(db, customerId, "SELECT public.cancel_booking($1, $2, 'r7')", [
      first.bookingId,
      reason,
    ]);
    expect(cancel.error).toBeUndefined();
    expect(await promoState(promoId, first.bookingId!)).toEqual({ usage: 0, redemptions: 0 });
    expect((await validate()).ok).toBe(true);
    expect(await listed()).toBe(1);

    // Server-side check in tg_validate_booking_service agrees.
    const second = await bookWithPromo(promoId, who);
    expect(second.error).toBeUndefined();
    expect(await promoState(promoId, second.bookingId!)).toEqual({ usage: 1, redemptions: 1 });
    expect(await validate()).toMatchObject({ ok: false, reason: "first_booking_only" });
    const third = await bookWithPromo(promoId, who);
    expect(third.ok).toBe(false);
    expect(third.error).toMatch(/first-booking only/);
  });
});

// ---------------------------------------------------------------------------
// expire_unpaid_confirmed_bookings: re-check after the lock
// ---------------------------------------------------------------------------
async function unpaidOnlineLesson(startIn: string): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db);
  await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
  await asServiceRole(db, () =>
    db.query("DELETE FROM public.payments WHERE booking_id = $1", [bookingId]),
  );
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER USER;
    UPDATE public.bookings
       SET service_mode = 'online',
           start_at = now() + interval '${startIn}', end_at = now() + interval '${startIn}' + interval '1 hour',
           status_changed_at = now() - interval '3 hours'
     WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER USER;
  `);
  return bookingId;
}

describe("expire_unpaid_confirmed_bookings re-checks payment after locking", () => {
  it("skips a lesson whose card payment is captured while the sweep runs", async () => {
    const first = await unpaidOnlineLesson("-50 minutes");
    const paidMeanwhile = await unpaidOnlineLesson("-40 minutes");
    const paymob = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.payment_methods WHERE code = 'paymob' LIMIT 1",
    );

    // Test-only: when the sweep notifies about the first lesson, the second
    // lesson's card payment lands (a concurrent capture the sweep's candidate
    // query could not see).
    await db.exec(`
      CREATE FUNCTION public.__r7_capture_meanwhile() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM public.payments WHERE booking_id = '${paidMeanwhile}') THEN
          INSERT INTO public.payments (
            booking_id, customer_id, amount, status, payment_method_id,
            payment_method_type, payment_method_code, method, currency, metadata
          )
          SELECT b.id, b.customer_id, b.price_total, 'pending', '${paymob[0]!.id}',
                 'online', 'paymob', 'paymob', 'EGP', '{}'::jsonb
          FROM public.bookings b WHERE b.id = '${paidMeanwhile}';
          PERFORM set_config('app.ledger_internal_capture', 'on', true);
          UPDATE public.payments SET status = 'captured', captured_at = now()
          WHERE booking_id = '${paidMeanwhile}';
          PERFORM set_config('app.ledger_internal_capture', 'off', true);
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER __r7_capture_meanwhile AFTER INSERT ON public.notifications
        FOR EACH ROW WHEN (NEW.booking_id = '${first}' AND NEW.payload->>'reason' = 'unpaid_expired')
        EXECUTE FUNCTION public.__r7_capture_meanwhile();
    `);
    try {
      await asServiceRole(db, () =>
        db.exec("UPDATE public.payment_methods SET is_active = true WHERE code = 'paymob'"),
      );
      await asServiceRole(db, () => db.query("SELECT public.expire_unpaid_confirmed_bookings()"));
    } finally {
      await db.exec(`
        DROP TRIGGER IF EXISTS __r7_capture_meanwhile ON public.notifications;
        DROP FUNCTION IF EXISTS public.__r7_capture_meanwhile();
      `);
    }

    expect(await bookingStatus(db, first)).toBe("cancelled");
    expect(await bookingStatus(db, paidMeanwhile)).toBe("confirmed");
    const notes = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.notifications
       WHERE booking_id = $1 AND payload->>'reason' = 'unpaid_expired'`,
      [paidMeanwhile],
    );
    expect(notes[0]!.n).toBe(0);
    // The expiry flag is back off after the sweep.
    const flag = await queryRows<{ f: string | null }>(
      db,
      "SELECT current_setting('app.unpaid_expiry_in_progress', true) AS f",
    );
    expect(flag[0]!.f ?? "off").not.toBe("on");
  });

  it("keeps the function SECURITY DEFINER and closed to app roles", async () => {
    const rows = await queryRows<{ secdef: boolean; anon: boolean; auth: boolean }>(
      db,
      `SELECT p.prosecdef AS secdef,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
         FROM pg_proc p WHERE p.oid = 'public.expire_unpaid_confirmed_bookings()'::regprocedure`,
    );
    expect(rows[0]).toEqual({ secdef: true, anon: false, auth: false });
  });
});
