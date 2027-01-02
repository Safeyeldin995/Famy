import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  cancellationReasonFor,
  tryAsUser,
} from "./booking-lifecycle.harness";

let db: PGlite;

describe("wallet checkout database", { concurrent: false }, () => {
  beforeAll(async () => {
    db = await createBookingLifecycleDb();
  }, 120_000);

  afterAll(async () => {
    await db?.close();
  });

  describe("customer_apply_wallet_at_checkout", () => {
    it("debits wallet idempotently and reduces the card amount", async () => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      const topUp = await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_adjust_customer_wallet($1, 'credit', 40, 'test top-up', NULL, gen_random_uuid()::text)",
        [IDS.customer],
      );
      expect(topUp.error).toBeUndefined();
      const { paymobId } = await seedPaymentsForBooking(db, bookingId);
      const available = await tryAsUser(
        db,
        IDS.customer,
        "SELECT available_amount::text AS available FROM public.customer_wallet_balances()",
      );
      expect(Number(available.rows?.[0]?.available)).toBeGreaterThanOrEqual(40);

      const first = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid) AS payload",
        [paymobId],
      );
      expect(first.error).toBeUndefined();
      const walletSpent = (first.rows?.[0]?.payload as { wallet_spent?: number })?.wallet_spent;
      expect(Number(walletSpent)).toBeGreaterThan(0);
      const second = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid)",
        [paymobId],
      );
      expect(second.error).toBeUndefined();

      const payment = await queryRows<{ amount: string; meta: string }>(
        db,
        "SELECT amount::text AS amount, metadata::text AS meta FROM public.payments WHERE id = $1",
        [paymobId],
      );
      expect(Number(payment[0]?.amount)).toBeLessThan(500);

      const debits = await queryRows<{ count: string }>(
        db,
        `SELECT count(*)::text AS count FROM public.customer_wallet_entries
       WHERE idempotency_key = $1`,
        [`checkout_spend:${paymobId}`],
      );
      expect(debits[0]?.count).toBe("1");
    });

    it("restore_customer_wallet_checkout_debit credits back a pending Paymob wallet spend", async () => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      const { paymobId } = await seedPaymentsForBooking(db, bookingId);
      await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_adjust_customer_wallet($1, 'credit', 40, 'test top-up', NULL, gen_random_uuid()::text)",
        [IDS.customer],
      );
      const applied = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid)",
        [paymobId],
      );
      expect(applied.error).toBeUndefined();
      const restored = await asServiceRole(db, () =>
        db.query(`SELECT public.restore_customer_wallet_checkout_debit($1::uuid)`, [bookingId]),
      );
      expect(restored).toBeDefined();
      const release = await queryRows<{ count: string }>(
        db,
        `SELECT count(*)::text AS count FROM public.customer_wallet_entries
       WHERE idempotency_key = $1`,
        [`checkout_release:${paymobId}`],
      );
      expect(release[0]?.count).toBe("1");
      const funded = await queryRows<{ total: string }>(
        db,
        `SELECT public.payment_checkout_funded_total(p.*)::text AS total
       FROM public.payments p WHERE id = $1`,
        [paymobId],
      );
      const meta = await queryRows<{ released: string }>(
        db,
        `SELECT metadata->>'wallet_checkout_released' AS released FROM public.payments WHERE id = $1`,
        [paymobId],
      );
      expect(Number(meta[0]?.released)).toBeGreaterThan(0);
      const cardDue = await queryRows<{ amount: string; checkout_total: string }>(
        db,
        `SELECT amount::text AS amount, metadata->>'checkout_total' AS checkout_total
       FROM public.payments WHERE id = $1`,
        [paymobId],
      );
      expect(Number(funded[0]?.total)).toBeCloseTo(Number(cardDue[0]?.amount), 2);
      expect(Number(funded[0]?.total)).toBeLessThan(Number(cardDue[0]?.checkout_total ?? 500));
    });

    it("refuses wallet apply when the booking is no longer payable", async () => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      const { paymobId } = await seedPaymentsForBooking(db, bookingId);
      await asServiceRole(db, () =>
        db.query(`UPDATE public.bookings SET status = 'cancelled' WHERE id = $1`, [bookingId]),
      );
      const result = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid)",
        [paymobId],
      );
      expect(result.error).toMatch(/no longer payable/);
    });

    it("blocks customer wallet release while a pending checkout is still open", async () => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      const { paymobId } = await seedPaymentsForBooking(db, bookingId);
      await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_adjust_customer_wallet($1, 'credit', 40, 'test top-up', NULL, gen_random_uuid()::text)",
        [IDS.customer],
      );
      await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid)",
        [paymobId],
      );
      const blocked = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_release_booking_checkout_wallet($1::uuid)",
        [bookingId],
      );
      expect(blocked.error).toMatch(/still active/);
    });

    it("customer cancel releases wallet debit when checkout stays pending", async () => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      const { paymobId } = await seedPaymentsForBooking(db, bookingId);
      await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_adjust_customer_wallet($1, 'credit', 40, 'test top-up', NULL, gen_random_uuid()::text)",
        [IDS.customer],
      );
      await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid)",
        [paymobId],
      );
      const customerReason = await cancellationReasonFor(db, "customer", ["confirmed"]);
      const cancel = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.cancel_booking($1, $2, NULL)",
        [bookingId, customerReason],
      );
      expect(cancel.error).toBeUndefined();
      const release = await queryRows<{ count: string }>(
        db,
        `SELECT count(*)::text AS count FROM public.customer_wallet_entries
       WHERE idempotency_key = $1`,
        [`checkout_release:${paymobId}`],
      );
      expect(release[0]?.count).toBe("1");
    });
  });

  describe("in-home booking paid fully from the wallet", () => {
    const balance = async () =>
      Number(
        (
          await tryAsUser(
            db,
            IDS.customer,
            "SELECT available_amount::text AS available FROM public.customer_wallet_balances()",
          )
        ).rows?.[0]?.available,
      );

    const walletPaidInHomeBooking = async (startsIn: string) => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      await db.query(
        `UPDATE public.bookings SET start_at = now() + $2::interval,
       end_at = now() + $2::interval + interval '4 hours' WHERE id = $1`,
        [bookingId, startsIn],
      );
      const mode = await queryRows<{ mode: string }>(
        db,
        "SELECT service_mode::text AS mode FROM public.bookings WHERE id = $1",
        [bookingId],
      );
      expect(mode[0]?.mode).toBe("in_person");
      await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_adjust_customer_wallet($1, 'credit', 5000, 'test top-up', NULL, gen_random_uuid()::text)",
        [IDS.customer],
      );
      const before = await balance();
      const { paymobId } = await seedPaymentsForBooking(db, bookingId);
      const applied = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid) AS payload",
        [paymobId],
      );
      expect(applied.error).toBeUndefined();
      const payload = applied.rows?.[0]?.payload as {
        wallet_spent?: number;
        paid_via_wallet_only?: boolean;
      };
      expect(payload.paid_via_wallet_only).toBe(true);
      const spent = Number(payload.wallet_spent);
      expect(spent).toBeGreaterThan(0);
      expect(await balance()).toBeCloseTo(before - spent, 2);
      return { bookingId, paymobId, before, spent };
    };

    const customerCancel = async (bookingId: string) => {
      const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
      return tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
        bookingId,
        reason,
      ]);
    };

    const situation = async (paymobId: string) =>
      (
        await tryAsUser(
          db,
          IDS.adminUser,
          `SELECT public.admin_payment_situation(
             p.status::text, p.payment_method_type, p.method::text, p.proof_path, b.status::text, false, p.metadata
           ) AS s
           FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
           WHERE p.id = $1`,
          [paymobId],
        )
      ).rows?.[0]?.s;

    const credits = (bookingId: string) =>
      queryRows<{ amount: string; reason: string }>(
        db,
        `SELECT amount::text AS amount, reason FROM public.customer_wallet_entries
       WHERE booking_id = $1 AND direction = 'credit'`,
        [bookingId],
      );

    it("free-window cancel refunds the wallet automatically, once", async () => {
      // A week ahead: well inside the free cancellation window.
      const { bookingId, paymobId, before } = await walletPaidInHomeBooking("7 days");

      const cancel = await customerCancel(bookingId);
      expect(cancel.error).toBeUndefined();
      const booking = await queryRows<{ status: string }>(
        db,
        "SELECT status::text AS status FROM public.bookings WHERE id = $1",
        [bookingId],
      );
      expect(booking[0]?.status).toBe("cancelled");

      const rows = await credits(bookingId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.reason).toBe("customer_cancelled_refund");
      expect(await balance()).toBeCloseTo(before, 2);

      const paymentAfter = await queryRows<{ status: string; settled: string | null }>(
        db,
        `SELECT status::text AS status, metadata->>'refund_settled_via_wallet' AS settled
         FROM public.payments WHERE id = $1`,
        [paymobId],
      );
      expect(paymentAfter[0]?.settled).toBe("true");
      const s = await situation(paymobId);
      expect(s).not.toBe("refundDue");
      expect(s).toBe("refunded");

      // A second credit call (same customer context) must not credit again.
      await db.exec("BEGIN");
      try {
        await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [IDS.customer]);
        await db.query("SELECT set_config('request.jwt.claim.role', 'service_role', true)");
        await db.exec("SET LOCAL ROLE service_role");
        await db.query("SELECT public.credit_customer_wallet_customer_cancelled($1::uuid)", [
          bookingId,
        ]);
        await db.exec("COMMIT");
      } catch (error) {
        await db.exec("ROLLBACK");
        throw error;
      }
      // And a second cancel is refused.
      const again = await customerCancel(bookingId);
      expect(again.error).toBeDefined();
      expect(await credits(bookingId)).toHaveLength(1);
      expect(await balance()).toBeCloseTo(before, 2);
    });

    it("late (fee) cancel before start credits the wallet minus the fee (#1090)", async () => {
      const prev = await queryRows<{ value: unknown }>(
        db,
        "SELECT value FROM public.settings WHERE key = 'cancellation_policy'",
      );
      await asServiceRole(db, () =>
        db.query("UPDATE public.settings SET value = $1::jsonb WHERE key = 'cancellation_policy'", [
          JSON.stringify({ fee_mode: "percent", fee_value: 10, free_cancel_hours: 24 }),
        ]),
      );
      try {
        // One hour ahead: outside the 24 hour free window.
        const { bookingId, paymobId, before, spent } = await walletPaidInHomeBooking("1 hour");
        const fee = await tryAsUser(
          db,
          IDS.customer,
          "SELECT public.booking_cancellation_fee($1)::text AS fee",
          [bookingId],
        );
        expect(Number(fee.rows?.[0]?.fee)).toBeGreaterThan(0);

        const cancel = await customerCancel(bookingId);
        expect(cancel.error).toBeUndefined();
        const feeAmount = Number(fee.rows?.[0]?.fee);
        const creds = await credits(bookingId);
        expect(creds).toHaveLength(1);
        expect(Number(creds[0]!.amount)).toBeCloseTo(spent - feeAmount, 2);
        expect(await balance()).toBeCloseTo(before - feeAmount, 2);
        const paymentAfter = await queryRows<{ status: string; settled: string | null }>(
          db,
          `SELECT status::text AS status, metadata->>'refund_settled_via_wallet' AS settled
           FROM public.payments WHERE id = $1`,
          [paymobId],
        );
        expect(paymentAfter[0]?.status).toBe("captured");
        expect(paymentAfter[0]?.settled).toBe("true");
      } finally {
        await asServiceRole(db, () =>
          db.query("UPDATE public.settings SET value = $1::jsonb WHERE key = 'cancellation_policy'", [
            JSON.stringify(prev[0]?.value),
          ]),
        );
      }
    });

    // A booking that starts in `startsIn`, with its payment (not yet paid).
    const inHomeBookingAt = async (startsIn: string) => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
      await db.query(
        `UPDATE public.bookings SET start_at = now() + $2::interval,
       end_at = now() + $2::interval + interval '4 hours' WHERE id = $1`,
        [bookingId, startsIn],
      );
      const { paymobId } = await seedPaymentsForBooking(db, bookingId);
      return { bookingId, paymobId };
    };

    // Marks the card payment as captured, the way the card gateway would.
    const captureCard = (paymobId: string) =>
      asServiceRole(db, () =>
        db.exec(`
          SELECT set_config('app.ledger_internal_capture', 'on', true);
          UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
        `),
      );

    it("in-home card-only booking: free-window cancel credits the wallet (#1090)", async () => {
      const { bookingId, paymobId } = await inHomeBookingAt("7 days");
      await captureCard(paymobId);
      const before = await balance();
      const amount = await queryRows<{ a: string }>(
        db,
        "SELECT amount::text AS a FROM public.payments WHERE id = $1",
        [paymobId],
      );

      const cancel = await customerCancel(bookingId);
      expect(cancel.error).toBeUndefined();
      const creds = await credits(bookingId);
      expect(creds).toHaveLength(1);
      expect(Number(creds[0]!.amount)).toBeCloseTo(Number(amount[0]!.a), 2);
      expect(await balance()).toBeCloseTo(before + Number(amount[0]!.a), 2);
      const refund = await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_record_payment_refund($1, 'REF-DUP')",
        [paymobId],
      );
      expect(refund.error).toMatch(/already settled via customer wallet/i);
    });

    it("in-home part-wallet, part-card booking: free-window cancel credits the full held amount", async () => {
      const WALLET_PART = 40;
      const { bookingId, paymobId } = await inHomeBookingAt("7 days");
      // Drain the shared test wallet down to a small balance so the wallet
      // covers only part of the booking; the card pays the rest.
      const current = await balance();
      expect(current).toBeGreaterThan(WALLET_PART);
      await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_adjust_customer_wallet($1, 'debit', $2, 'test drain to part-wallet balance', NULL, gen_random_uuid()::text)",
        [IDS.customer, Number((current - WALLET_PART).toFixed(2))],
      );
      const applied = await tryAsUser(
        db,
        IDS.customer,
        "SELECT public.customer_apply_wallet_at_checkout($1::uuid) AS payload",
        [paymobId],
      );
      expect(applied.error).toBeUndefined();
      const payload = applied.rows?.[0]?.payload as {
        wallet_spent?: number;
        paid_via_wallet_only?: boolean;
      };
      expect(payload.paid_via_wallet_only).toBe(false);
      expect(Number(payload.wallet_spent)).toBeCloseTo(WALLET_PART, 2);
      await captureCard(paymobId);
      const afterApply = await balance();
      const cardRows = await queryRows<{ amount: string }>(
        db,
        "SELECT amount::text AS amount FROM public.payments WHERE id = $1",
        [paymobId],
      );
      const cardPart = Number(cardRows[0]?.amount);
      expect(cardPart).toBeGreaterThan(0);

      const cancel = await customerCancel(bookingId);
      expect(cancel.error).toBeUndefined();
      const rows = await credits(bookingId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.reason).toBe("customer_cancelled_refund");

      const meta = await queryRows<{ portion: string | null; carried: string | null; settled: string | null }>(
        db,
        `SELECT metadata->>'wallet_refund_portion' AS portion,
                metadata->>'carried_fees_settled' AS carried,
                metadata->>'refund_settled_via_wallet' AS settled
         FROM public.payments WHERE id = $1`,
        [paymobId],
      );
      const carried = Number(meta[0]?.carried ?? 0);
      // Wallet part plus card part, minus carried fees (no cancellation fee in the free window).
      const fullHeld = WALLET_PART + cardPart - carried;
      expect(Number(rows[0]?.amount)).toBeCloseTo(fullHeld, 2);
      expect(Number(meta[0]?.portion)).toBeCloseTo(fullHeld, 2);
      expect(meta[0]?.settled).toBe("true");
      expect(await balance()).toBeCloseTo(afterApply + fullHeld, 2);
      expect(await situation(paymobId)).toBe("refunded");
    });

    it("admin cannot record a second refund after the automatic in-home wallet refund", async () => {
      const { bookingId, paymobId } = await walletPaidInHomeBooking("7 days");
      const cancel = await customerCancel(bookingId);
      expect(cancel.error).toBeUndefined();

      const refund = await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_record_payment_refund($1, 'REF-DUP-INHOME')",
        [paymobId],
      );
      expect(refund.error).toMatch(/settled via customer wallet/);
    });
  });

  describe("provider payout hold after lesson report", () => {
    it("reduces payable balance when an open report credits exist", async () => {
      const { bookingId } = await seedLifecycleBooking(db, { status: "completed" });
      await asServiceRole(db, () =>
        db.exec(`
        INSERT INTO public.online_lesson_issue_reports (
          booking_id, reported_by, reporter_role, category, description, status
        ) VALUES (
          '${bookingId}', '${IDS.customer}', 'customer', 'behavior',
          'Provider behavior was inappropriate during the online lesson.', 'open'
        );
        UPDATE public.bookings SET provider_payout_held = true WHERE id = '${bookingId}';
      `),
      );

      await tryAsUser(
        db,
        IDS.adminUser,
        `SELECT public.ledger_insert_entry(
        $1, $2, 'online_provider_share', 'credit', 120, 'online', NULL, $3, NULL)`,
        [IDS.provider, bookingId, IDS.adminUser],
      );

      await tryAsUser(
        db,
        IDS.adminUser,
        `SELECT public.ledger_insert_entry(
        $1, $2, 'adjustment', 'debit', 120, NULL, $3, $4, NULL)`,
        [IDS.provider, bookingId, `lesson_report_hold:${bookingId}`, IDS.adminUser],
      );

      const over = await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_record_provider_payout($1, $2, 'TR-HOLD', 'payout')",
        [IDS.provider, 120],
      );
      expect(over.ok).toBe(false);
    });
  });

  describe("wallet refund settlement", () => {
    it("blocks admin_record_payment_refund after provider-cancel wallet credit", async () => {
      const { bookingId, paymobId } = await (async () => {
        const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
        await asServiceRole(db, () =>
          db.query(
            "UPDATE public.bookings SET start_at = now() + interval '2 days', end_at = now() + interval '2 days 4 hours' WHERE id = $1",
            [bookingId],
          ),
        );
        const { paymobId } = await seedPaymentsForBooking(db, bookingId);
        await asServiceRole(db, () =>
          db.exec(`
          SELECT set_config('app.ledger_internal_capture', 'on', true);
          UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
        `),
        );
        return { bookingId, paymobId };
      })();

      const reasons = await queryRows<{ id: string }>(
        db,
        "SELECT id FROM public.cancellation_reasons WHERE code = 'provider_emergency'",
      );
      await tryAsUser(db, IDS.providerUser, "SELECT public.cancel_booking($1, $2, NULL)", [
        bookingId,
        reasons[0]!.id,
      ]);

      const refund = await tryAsUser(
        db,
        IDS.adminUser,
        "SELECT public.admin_record_payment_refund($1, 'REF-DUP')",
        [paymobId],
      );
      expect(refund.error).toBeDefined();
    });
  });
});
