/**
 * #1090 — remaining PO audit on ef8886e6 (capture gate, promo, reviews, balances, concurrency).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  cancellationReasonFor,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { grantAdminOnlyRole } from "./migration-replay.harness";
import { tryAsService } from "./contracts/contract.harness";

let db: PGlite;
const INTEGRATION = 4343;
let nextOrder = 9_310_000;
let nextTxn = 9_710_000;
const ADMIN_B = "00000000-0000-0000-0000-000000000098";

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await db.query(
    `INSERT INTO auth.users (id, email, email_confirmed_at)
     VALUES ($1, 'second-admin@test', now()) ON CONFLICT (id) DO NOTHING`,
    [ADMIN_B],
  );
  await db.query(
    `INSERT INTO public.profiles (id, full_name) VALUES ($1, 'Second Admin') ON CONFLICT (id) DO NOTHING`,
    [ADMIN_B],
  );
  await grantAdminOnlyRole(db, ADMIN_B);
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
      `UPDATE public.bookings SET price_total = $2, price_provider_net = $3, price_commission_amount = $4,
         price_discount = COALESCE(price_discount, 0) WHERE id = $1`,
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

async function captureOnlinePaid(bookingId: string, total = 500, net = 400) {
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings SET price_total = $2, price_provider_net = $3, price_commission_amount = $4 WHERE id = $1`,
      [bookingId, total, net, total - net],
    ),
  );
  await asServiceRole(db, () => db.query("DELETE FROM public.payments WHERE booking_id = $1", [bookingId]));
  await asServiceRole(db, () =>
    db.exec(`UPDATE public.payment_methods SET is_active = true WHERE code IN ('paymob', 'cash_on_delivery');`),
  );
  const method = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.payment_methods WHERE code = 'paymob' LIMIT 1",
  );
  const paymobId = randomUUID();
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.payments (
         id, booking_id, customer_id, amount, status, payment_method_id,
         payment_method_type, payment_method_code, method, currency
       )
       SELECT $1, b.id, b.customer_id, b.price_total, 'pending', $3, 'online', 'paymob', 'paymob', 'EGP'
       FROM public.bookings b WHERE b.id = $2`,
      [paymobId, bookingId, method[0]!.id],
    ),
  );
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now()
      WHERE id = '${paymobId}';
    `),
  );
  return { paymobId, total, net };
}

async function holdAfterCustomerCancel(bookingId: string) {
  const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
  await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [bookingId, reason]);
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
  admin: string = IDS.adminUser,
) =>
  tryAsUser(
    db,
    admin as typeof IDS.adminUser,
    `SELECT public.admin_decide_booking_held_money($1, $2, $3::numeric, $4::numeric, 'final audit', $5) AS r`,
    [holdId, outcome, customer, provider, key],
  );

describe("maybe_queue_held_money_after_payment_capture", () => {
  it("does not queue when cancel happened before lesson start and admin captures later", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() + interval '2 days', end_at = now() + interval '2 days 2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    const paymentId = randomUUID();
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.payments (id, booking_id, customer_id, amount, status, payment_method_id, proof_path, metadata, payment_method_type, payment_method_code)
         SELECT $1, b.id, b.customer_id, b.price_total, 'pending_review', m.id, 'receipts/x.jpg', '{}'::jsonb, 'manual_transfer', 'instapay'
         FROM public.bookings b JOIN public.payment_methods m ON m.code = 'instapay' WHERE b.id = $2`,
        [paymentId, bookingId],
      ),
    );
    const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
    expect((await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [bookingId, reason])).error).toBeUndefined();
    const cap = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.provider_review_manual_payment($1, 'capture')",
      [paymentId],
    );
    expect(cap.error).toBeUndefined();
    const holds = await queryRows<{ n: string }>(
      db,
      "SELECT count(*)::text AS n FROM public.booking_admin_money_holds WHERE booking_id = $1",
      [bookingId],
    );
    expect(holds[0]!.n).toBe("0");
  });

  it("does not queue for no_show even when service time has passed", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "no_show" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '2 hours', end_at = now() - interval '1 hour' WHERE id = $1`,
        [bookingId],
      ),
    );
    const paymentId = randomUUID();
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.payments (id, booking_id, customer_id, amount, status, payment_method_id, proof_path, metadata, payment_method_type, payment_method_code)
         SELECT $1, b.id, b.customer_id, b.price_total, 'pending_review', m.id, 'receipts/x.jpg', '{}'::jsonb, 'manual_transfer', 'instapay'
         FROM public.bookings b JOIN public.payment_methods m ON m.code = 'instapay' WHERE b.id = $2`,
        [paymentId, bookingId],
      ),
    );
    await tryAsUser(db, IDS.adminUser, "SELECT public.provider_review_manual_payment($1, 'capture')", [paymentId]);
    const holds = await queryRows<{ n: string }>(
      db,
      "SELECT count(*)::text AS n FROM public.booking_admin_money_holds WHERE booking_id = $1",
      [bookingId],
    );
    expect(holds[0]!.n).toBe("0");
  });
});

describe("promo provider decision", () => {
  it("allows provider decision when price_provider_net exceeds the captured amount (promo subsidy)", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '2 hours',
         price_discount = 30 WHERE id = $1`,
        [bookingId],
      ),
    );
    const { paymobId } = await captureInHome(bookingId, 100, 80);
    await asServiceRole(db, () => db.query(`UPDATE public.payments SET amount = 70 WHERE id = $1`, [paymobId]));
    const holdId = await holdAfterCustomerCancel(bookingId);
    const decision = await decide(holdId, "provider", null, null, "promo-prov");
    expect(decision.error).toBeUndefined();
    expect(String(decision.error ?? "")).not.toMatch(/HELD_MONEY_PROVIDER_NET_TOO_HIGH/i);
    const share = await queryRows<{ amount: string }>(
      db,
      `SELECT amount::text AS amount FROM public.provider_ledger_entries
       WHERE booking_id = $1 AND kind = 'online_provider_share'`,
      [bookingId],
    );
    expect(Number(share[0]!.amount)).toBeCloseTo(56, 2);
  });
});

describe("provider_payout_held cleared after decision", () => {
  for (const outcome of ["customer", "provider", "split"] as const) {
    it(`clears provider_payout_held after ${outcome} decision and blocks a second share on completion`, async () => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      await asServiceRole(db, () =>
        db.query(
          `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '1 hour',
           provider_payout_held = true WHERE id = $1`,
          [bookingId],
        ),
      );
      const { total, net } = await captureInHome(bookingId, 200, 160);
      const holdId = await holdAfterCustomerCancel(bookingId);
      const args =
        outcome === "customer"
          ? { c: total, p: null as number | null }
          : outcome === "provider"
            ? { c: null, p: null }
            : { c: 100, p: 100 };
      expect(
        (await decide(holdId, outcome, args.c, args.p, `payout-held-${outcome}`)).error,
      ).toBeUndefined();
      const held = await queryRows<{ v: string }>(
        db,
        "SELECT provider_payout_held::text AS v FROM public.bookings WHERE id = $1",
        [bookingId],
      );
      expect(held[0]!.v).toBe("false");
      await asServiceRole(db, () =>
        db.query(`UPDATE public.bookings SET status = 'completed', completed_at = now() WHERE id = $1`, [bookingId]),
      );
      await tryAsService(db, "SELECT public.ledger_apply_booking_shares($1::uuid)", [bookingId]);
      const shares = await queryRows<{ n: string }>(
        db,
        `SELECT count(*)::text AS n FROM public.provider_ledger_entries
         WHERE booking_id = $1 AND kind = 'online_provider_share'`,
        [bookingId],
      );
      const expectedShares = outcome === "customer" ? 0 : 1;
      expect(Number(shares[0]!.n)).toBe(expectedShares);
      if (outcome === "provider") {
        const amt = await queryRows<{ a: string }>(
          db,
          `SELECT amount::text AS a FROM public.provider_ledger_entries
           WHERE booking_id = $1 AND kind = 'online_provider_share'`,
          [bookingId],
        );
        expect(Number(amt[0]!.a)).toBeCloseTo((net / 200) * 200, 1);
      }
    });
  }
});

describe("decision notifications", () => {
  it("stores English body_en with amounts for both parties", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { total } = await captureInHome(bookingId, 120, 96);
    const holdId = await holdAfterCustomerCancel(bookingId);
    expect((await decide(holdId, "customer", total, null, "notify-customer")).error).toBeUndefined();
    const notes = await queryRows<{ body_en: string; body_ar: string; user_id: string }>(
      db,
      `SELECT body_en, body_ar, user_id::text FROM public.notifications
       WHERE booking_id = $1 AND type = 'held_money_decided'`,
      [bookingId],
    );
    expect(notes.length).toBeGreaterThanOrEqual(1);
    const customerNote = notes.find((n) => n.user_id === IDS.customer);
    expect(customerNote!.body_en).toMatch(/After review/i);
    expect(customerNote!.body_en).toMatch(/EGP/);
    expect(customerNote!.body_ar).toMatch(/مراجعة فامي/);
    expect(customerNote!.body_en).not.toMatch(/مراجعة/);
  });
});

describe("two admins deciding the same hold", () => {
  it("allows one settlement and refuses the second with a different key", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '45 minutes', end_at = now() + interval '2 hours' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { total } = await captureInHome(bookingId);
    const holdId = await holdAfterCustomerCancel(bookingId);
    expect((await decide(holdId, "customer", total, null, "adm-a", IDS.adminUser)).error).toBeUndefined();
    expect((await decide(holdId, "provider", null, total, "adm-b", ADMIN_B)).error).toMatch(
      /already resolved|HELD_MONEY_ALREADY/i,
    );
  });
});

describe("report vs queue decision order", () => {
  it("queue decision closes an open lesson report", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnline(bookingId);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '35 minutes', end_at = now() + interval '25 minutes' WHERE id = $1`,
        [bookingId],
      ),
    );
    const { total } = await captureOnlinePaid(bookingId);
    await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.report_online_lesson_issue($1, 'behavior', 'Behavior issue during the online lesson')`,
      [bookingId],
    );
    const holdId = (
      await queryRows<{ id: string }>(
        db,
        "SELECT id FROM public.booking_admin_money_holds WHERE booking_id = $1 AND status = 'open'",
        [bookingId],
      )
    )[0]!.id;
    expect((await decide(holdId, "customer", total, null, "list-first")).error).toBeUndefined();
    const report = await queryRows<{ status: string }>(
      db,
      "SELECT status FROM public.online_lesson_issue_reports WHERE booking_id = $1",
      [bookingId],
    );
    expect(report[0]!.status).toBe("resolved");
  });
});

describe("held amount conservation", () => {
  async function sumBookingMoney(bookingId: string) {
    const wallet = await queryRows<{ a: string }>(
      db,
      `SELECT COALESCE(sum(amount), 0)::text AS a FROM public.customer_wallet_entries
       WHERE booking_id = $1 AND direction = 'credit'`,
      [bookingId],
    );
    const ledger = await queryRows<{ a: string }>(
      db,
      `SELECT COALESCE(sum(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::text AS a
       FROM public.provider_ledger_entries WHERE booking_id = $1`,
      [bookingId],
    );
    return { wallet: Number(wallet[0]!.a), ledger: Number(ledger[0]!.a) };
  }

  it("wallet + provider ledger matches decidable pool for split with carried fees", async () => {
    await db.query(
      "UPDATE public.customer_debts SET status = 'waived' WHERE customer_id = $1 AND status = 'open'",
      [IDS.customer],
    );
    const { bookingId: oldBookingId } = await seedLifecycleBooking(db, { status: "cancelled" });
    await db.query(
      `INSERT INTO public.customer_debts (id, customer_id, booking_id, provider_id, kind, amount)
       VALUES ($1, $2, $3, $4, 'late_cancellation', $5)`,
      [randomUUID(), IDS.customer, oldBookingId, IDS.provider, 25],
    );
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET start_at = now() - interval '1 hour', end_at = now() + interval '2 hours',
         price_total = 200, price_provider_net = 160 WHERE id = $1`,
        [bookingId],
      ),
    );
    const { paymobId } = await captureInHome(bookingId, 200, 160);
    const paid = Number(
      (await queryRows<{ a: string }>(db, "SELECT amount::text AS a FROM public.payments WHERE id = $1", [paymobId]))[0]!
        .a,
    );
    const decidableRow = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.booking_admin_decidable_amount($1)::text AS a",
      [bookingId],
    );
    expect(decidableRow.error).toBeUndefined();
    const decidable = Number((decidableRow.rows?.[0] as { a: string }).a);
    const holdId = await holdAfterCustomerCancel(bookingId);
    const customerPart = 80;
    const providerPart = decidable - customerPart;
    expect((await decide(holdId, "split", customerPart, providerPart, "balance-split")).error).toBeUndefined();
    const sums = await sumBookingMoney(bookingId);
    expect(sums.wallet).toBeCloseTo(customerPart, 1);
    expect(sums.wallet + providerPart).toBeCloseTo(decidable, 1);
    expect(paid).toBeGreaterThan(decidable);
  });
});