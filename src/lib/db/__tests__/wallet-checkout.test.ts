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
    // KNOWN GAP (pending product decision): today cancel_booking only credits the wallet for
    // online bookings. For in-home bookings no wallet credit is written, the payment stays
    // `captured`, nothing is flagged, and an admin sees it only as the derived "refundDue"
    // situation and must refund by hand. This test asserts that current behaviour.
    it(
      "known gap: in-home wallet-paid free-window cancel is not auto-refunded (stays captured)",
      async () => {
        const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
        // A week ahead: well inside the free cancellation window.
        await db.query(
          `UPDATE public.bookings SET start_at = now() + interval '7 days',
         end_at = now() + interval '7 days 4 hours' WHERE id = $1`,
          [bookingId],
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
        const captured = await queryRows<{ status: string }>(
          db,
          "SELECT status::text AS status FROM public.payments WHERE id = $1",
          [paymobId],
        );
        expect(captured[0]?.status).toBe("captured");

        const reason = await cancellationReasonFor(db, "customer", ["confirmed"]);
        const cancel = await tryAsUser(
          db,
          IDS.customer,
          "SELECT public.cancel_booking($1, $2, NULL)",
          [bookingId, reason],
        );
        expect(cancel.error).toBeUndefined();
        const booking = await queryRows<{ status: string }>(
          db,
          "SELECT status::text AS status FROM public.bookings WHERE id = $1",
          [bookingId],
        );
        expect(booking[0]?.status).toBe("cancelled");
        const credits = await queryRows<{ amount: string; reason: string }>(
          db,
          `SELECT amount::text AS amount, reason FROM public.customer_wallet_entries
       WHERE booking_id = $1 AND direction = 'credit'`,
          [bookingId],
        );
        expect(credits).toHaveLength(0);
        expect(await balance()).toBeCloseTo(before - spent, 2);
        const paymentAfter = await queryRows<{ status: string }>(
          db,
          "SELECT status::text AS status FROM public.payments WHERE id = $1",
          [paymobId],
        );
        expect(paymentAfter[0]?.status).toBe("captured");
      },
    );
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
