import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  setBookingStatusAsSystem,
  tryAsUser,
} from "./booking-lifecycle.harness";

/**
 * 20261210190000_admin_notify_counts_status:
 * 1) document, certificate and fee-receipt reviews notify the affected user;
 * 2) provider work-queue counts skip applicants and count service requests once;
 * 3) admin_set_booking_status('cancelled') follows cancel_booking's admin money
 *    path, and 'completed' still applies the ledger shares.
 */
let db: PGlite;

const APPLICANT_USER = "00000000-0000-0000-0000-0000000000a1";
const APPLICANT = "00000000-0000-0000-0000-0000000001a1";

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db); // approved providers, customer, admin
  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${APPLICANT_USER}', '{"signup_role":"provider","full_name":"Draft Applicant"}')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.providers (id, profile_id, hourly_rate, onboarding_status, bio_en, bio_ar)
    VALUES ('${APPLICANT}', '${APPLICANT_USER}', 150, 'DRAFT', 'Bio', 'سيرة')
    ON CONFLICT (id) DO NOTHING;
  `);
  await asServiceRole(db, () =>
    db.exec(
      `UPDATE public.settings SET value = '{"fee_mode":"fixed","fee_value":50,"free_cancel_hours":2}'::jsonb
       WHERE key = 'cancellation_policy';
       UPDATE public.settings
       SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('ledger_auto_from', (now() - interval '1 day'))
       WHERE key = 'provider_settlement';`,
    ),
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

type Note = {
  type: string;
  category: string;
  title_ar: string;
  body_ar: string;
  body_en: string;
  deep_link: string | null;
};

async function notificationsFor(userId: string, type: string): Promise<Note[]> {
  return queryRows<Note>(
    db,
    `SELECT type, category, title_ar, body_ar, body_en, deep_link
     FROM public.notifications WHERE user_id = $1 AND type = $2 ORDER BY created_at, id`,
    [userId, type],
  );
}

function expectCleanArabic(note: Note) {
  for (const text of [note.title_ar, note.body_ar]) {
    expect(text).not.toMatch(/[.۔]\s*$/);
    expect(text).not.toMatch(/[-]/);
  }
}

async function pendingDocument(providerId: string): Promise<string> {
  const id = randomUUID();
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.provider_documents (id, provider_id, type, storage_path, status)
       VALUES ($1, $2, 'id_card_front', $3, 'pending')`,
      [id, providerId, `${providerId}/id-${id}.jpg`],
    ),
  );
  return id;
}

const reviewDocument = (id: string, status: "approved" | "rejected", reason: string | null) =>
  tryAsUser(
    db,
    IDS.adminUser,
    `SELECT public.admin_review_provider_document($1, $2::public.verification_status, $3)`,
    [id, status, reason],
  );

describe("review notifications", () => {
  it("a rejected document tells the provider why, once per decision", async () => {
    const docId = await pendingDocument(IDS.provider);
    const before = (await notificationsFor(IDS.providerUser, "provider_document_rejected")).length;

    expect((await reviewDocument(docId, "rejected", "الصورة غير واضحة")).error).toBeUndefined();
    // Same decision again: no second notification.
    expect((await reviewDocument(docId, "rejected", "الصورة غير واضحة")).error).toBeUndefined();

    const notes = await notificationsFor(IDS.providerUser, "provider_document_rejected");
    expect(notes).toHaveLength(before + 1);
    const note = notes.at(-1)!;
    expect(note.category).toBe("provider");
    expect(note.deep_link).toBe("/pro/documents");
    expect(note.body_ar).toContain("الصورة غير واضحة");
    expect(note.body_en).toContain("الصورة غير واضحة");
    expectCleanArabic(note);

    // Approving sends nothing new.
    const approvedDoc = await pendingDocument(IDS.provider);
    expect((await reviewDocument(approvedDoc, "approved", null)).error).toBeUndefined();
    expect(await notificationsFor(IDS.providerUser, "provider_document_rejected")).toHaveLength(
      before + 1,
    );
  });

  it("a certificate review tells the provider the outcome and the reason", async () => {
    const certId = randomUUID();
    await db.query(
      `INSERT INTO public.provider_certificates (id, provider_id, title, issuer, file_path)
       VALUES ($1, $2, 'TEFL', 'British Council', $3)`,
      [certId, IDS.provider, `${IDS.provider}/cert-${certId}.pdf`],
    );
    const review = (status: string, note: string | null) =>
      tryAsUser(
        db,
        IDS.adminUser,
        `SELECT (public.admin_review_provider_certificate($1, $2, $3)).id`,
        [certId, status, note],
      );

    expect((await review("rejected", "الملف لا يظهر الاسم")).error).toBeUndefined();
    const rejected = await notificationsFor(IDS.providerUser, "provider_certificate_rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].deep_link).toBe("/pro/setup/certificates");
    expect(rejected[0].category).toBe("provider");
    expect(rejected[0].body_ar).toContain("TEFL");
    expect(rejected[0].body_ar).toContain("الملف لا يظهر الاسم");
    expectCleanArabic(rejected[0]);

    // Reset to pending sends nothing; verify sends one notification.
    expect((await review("pending", null)).error).toBeUndefined();
    expect((await review("verified", null)).error).toBeUndefined();
    expect((await review("verified", null)).error).toBeUndefined();
    const verified = await notificationsFor(IDS.providerUser, "provider_certificate_verified");
    expect(verified).toHaveLength(1);
    expectCleanArabic(verified[0]);
    expect(await notificationsFor(IDS.providerUser, "provider_certificate_rejected")).toHaveLength(
      1,
    );

    // Unknown certificate keeps its error.
    const missing = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT (public.admin_review_provider_certificate($1, 'verified', NULL)).id`,
      [randomUUID()],
    );
    expect(missing.error).toMatch(/CERTIFICATE_NOT_FOUND/);
  });

  it("a fee receipt review tells the customer: rejected with the reason, then confirmed", async () => {
    const debtBooking = await seedLifecycleBooking(db, { status: "confirmed" });
    await seedPaymentsForBooking(db, debtBooking.bookingId);
    await setBookingStatusAsSystem(db, debtBooking.bookingId, "on_the_way");
    const reasons = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.cancellation_reasons WHERE code = 'customer_change_of_plans'",
    );
    const cancelled = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.cancel_booking($1, $2, NULL)",
      [debtBooking.bookingId, reasons[0].id],
    );
    expect(cancelled.error).toBeUndefined();

    for (const r of ["n1", "n2"]) {
      await db.query(
        "INSERT INTO storage.objects (bucket_id, name) VALUES ('payment-proofs', $1)",
        [`fees/${IDS.customer}/${r}.jpg`],
      );
    }
    const submit = (r: string) =>
      tryAsUser(db, IDS.customer, `SELECT public.customer_submit_debt_instapay($1) AS id`, [
        `fees/${IDS.customer}/${r}.jpg`,
      ]);

    const first = await submit("n1");
    expect(first.error).toBeUndefined();
    const reject = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_review_debt_settlement($1, false, 'لم يصل المبلغ')",
      [first.rows![0].id],
    );
    expect(reject.error).toBeUndefined();
    const rejected = await notificationsFor(IDS.customer, "fee_payment_rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].body_ar).toContain("لم يصل المبلغ");
    expect(rejected[0].deep_link).toBe("/home");
    expectCleanArabic(rejected[0]);

    const second = await submit("n2");
    expect(second.error).toBeUndefined();
    const approve = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_review_debt_settlement($1, true)",
      [second.rows![0].id],
    );
    expect(approve.error).toBeUndefined();
    const confirmed = await notificationsFor(IDS.customer, "fee_payment_confirmed");
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0].title_ar).toBe("تم تأكيد دفع الرسوم");
    expectCleanArabic(confirmed[0]);
  });
});

describe("provider work-queue counts", () => {
  async function counts(): Promise<Record<string, number>> {
    const r = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT queue, item_count::int AS n FROM public.admin_work_queue_counts()",
    );
    expect(r.error).toBeUndefined();
    return Object.fromEntries(
      (r.rows as { queue: string; n: number }[]).map((x) => [x.queue, x.n]),
    );
  }
  async function queueProviders(queue: string): Promise<string[]> {
    const r = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT provider_id::text AS id FROM public.admin_work_queue_provider_ids($1)",
      [queue],
    );
    expect(r.error).toBeUndefined();
    return (r.rows as { id: string }[]).map((x) => x.id);
  }

  it("skips applicants and counts approved providers' service requests once", async () => {
    const before = await counts();
    // 20261217200000: pending_services counts the providers its list shows (was hard-coded 0).
    expect(before.pending_services).toBe((await queueProviders("pending_services")).length);

    // Applicant (DRAFT): a pending document and a pending service are not counted.
    await pendingDocument(APPLICANT);
    const services = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.services WHERE slug <> 'hourly-babysitting' AND is_active ORDER BY slug LIMIT 2",
    );
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.provider_services (provider_id, service_id, status) VALUES ($1, $2, 'pending')`,
        [APPLICANT, services[0].id],
      ),
    );
    const afterApplicant = await counts();
    expect(afterApplicant.pending_documents).toBe(before.pending_documents);
    expect(afterApplicant.new_service_requests).toBe(before.new_service_requests);
    // 20261217200000: pending_services counts the providers its list shows (was hard-coded 0).
    expect(afterApplicant.pending_services).toBe((await queueProviders("pending_services")).length);
    expect(await queueProviders("pending_documents")).not.toContain(APPLICANT);
    expect(await queueProviders("pending_services")).not.toContain(APPLICANT);

    // Approved provider: counted once, as a service request.
    await pendingDocument(IDS.provider);
    await asServiceRole(db, async () => {
      await db.query("SELECT set_config('app.provider_service_request', '1', true)");
      await db.query(
        `INSERT INTO public.provider_services (provider_id, service_id, status) VALUES ($1, $2, 'pending')`,
        [IDS.provider, services[1].id],
      );
    });
    const afterApproved = await counts();
    expect(afterApproved.pending_documents).toBe(before.pending_documents + 1);
    expect(afterApproved.new_service_requests).toBe(before.new_service_requests + 1);
    // 20261217200000: pending_services counts the providers its list shows (was hard-coded 0).
    expect(afterApproved.pending_services).toBe((await queueProviders("pending_services")).length);
    expect(await queueProviders("pending_documents")).toContain(IDS.provider);
    expect(await queueProviders("new_service_requests")).toEqual(
      await queueProviders("pending_services"),
    );
  });
});

describe("admin status box", () => {
  async function topUpWallet(amount: number) {
    const r = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_adjust_customer_wallet($1, 'credit', $2, 'status box top-up', NULL, $3)",
      [IDS.customer, amount, randomUUID()],
    );
    expect(r.error).toBeUndefined();
  }
  async function walletEntries(bookingId: string, reason: string) {
    const rows = await queryRows<{ count: string; sum: string }>(
      db,
      `SELECT count(*)::text AS count, COALESCE(sum(amount), 0)::text AS sum
       FROM public.customer_wallet_entries WHERE booking_id = $1 AND reason = $2`,
      [bookingId, reason],
    );
    return { count: Number(rows[0]!.count), sum: Number(rows[0]!.sum) };
  }
  async function cancellation(bookingId: string) {
    const rows = await queryRows<{ role: string; fee: string; previous: string; note: string }>(
      db,
      `SELECT cancelled_by_role AS role, cancellation_fee::text AS fee,
              previous_status::text AS previous, note
       FROM public.booking_cancellations WHERE booking_id = $1`,
      [bookingId],
    );
    return rows;
  }
  const setStatus = (bookingId: string, status: string, reason: string) =>
    tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_set_booking_status($1::uuid, $2::public.booking_status, $3)`,
      [bookingId, status, reason],
    );

  it("cancel from an advanced status returns the wallet amount reserved at checkout and records the cancellation", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await topUpWallet(40);
    const { paymobId } = await seedPaymentsForBooking(db, bookingId);
    const applied = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.customer_apply_wallet_at_checkout($1::uuid) AS payload",
      [paymobId],
    );
    expect(applied.error).toBeUndefined();
    const spent = Number((applied.rows?.[0]?.payload as { wallet_spent?: number })?.wallet_spent);
    expect(spent).toBeGreaterThan(0);
    await setBookingStatusAsSystem(db, bookingId, "on_the_way");

    const r = await setStatus(bookingId, "cancelled", "provider stuck on the way");
    expect(r.error).toBeUndefined();

    const released = await walletEntries(bookingId, "checkout_release");
    expect(released.count).toBe(1);
    expect(released.sum).toBeCloseTo(spent, 2);
    expect(await cancellation(bookingId)).toEqual([
      { role: "admin", fee: "0.00", previous: "on_the_way", note: "provider stuck on the way" },
    ]);
    // No fee debt for an admin cancel.
    const debts = await queryRows(db, "SELECT 1 FROM public.customer_debts WHERE booking_id = $1", [
      bookingId,
    ]);
    expect(debts).toHaveLength(0);
  });

  it("cancel with money held leaves it for the refund queue, like the «إلغاء» button", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const { paymobId } = await seedPaymentsForBooking(db, bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments
        SET status = 'captured', captured_at = now(), payment_method_type = 'online'
        WHERE id = '${paymobId}';
      `),
    );
    const r = await setStatus(bookingId, "cancelled", "support cancel");
    expect(r.error).toBeUndefined();
    const pay = await queryRows<{ status: string }>(
      db,
      "SELECT status::text AS status FROM public.payments WHERE id = $1",
      [paymobId],
    );
    expect(pay[0].status).toBe("captured");
    expect(await walletEntries(bookingId, "provider_cancelled")).toEqual({ count: 0, sum: 0 });
    expect((await cancellation(bookingId))[0]?.role).toBe("admin");
    const refundDue = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT (public.admin_payment_queue_counts() ->> 'refunds_due')::int AS n",
    );
    expect(Number(refundDue.rows?.[0]?.n)).toBeGreaterThan(0);
  });

  it("complete applies the ledger shares", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const { paymobId } = await seedPaymentsForBooking(db, bookingId);
    await asServiceRole(db, () =>
      db.exec(`
        UPDATE public.bookings
        SET price_total = 500, price_provider_net = 400,
            price_commission_percent = 20, price_commission_amount = 100
        WHERE id = '${bookingId}';
        DELETE FROM public.payments WHERE booking_id = '${bookingId}' AND id <> '${paymobId}';
        SELECT set_config('app.ledger_internal_capture', 'on', true);
        UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      `),
    );
    await setBookingStatusAsSystem(db, bookingId, "completion_requested");
    const before = await queryRows<{ n: number }>(
      db,
      "SELECT count(*)::int AS n FROM public.provider_ledger_entries WHERE booking_id = $1",
      [bookingId],
    );
    const r = await setStatus(bookingId, "completed", "customer did not confirm");
    expect(r.error).toBeUndefined();
    const after = await queryRows<{ n: number }>(
      db,
      "SELECT count(*)::int AS n FROM public.provider_ledger_entries WHERE booking_id = $1",
      [bookingId],
    );
    expect(after[0].n).toBeGreaterThan(before[0].n);
    const share = await queryRows<{ amount: string }>(
      db,
      "SELECT amount::text AS amount FROM public.provider_ledger_entries WHERE booking_id = $1 AND kind = 'online_provider_share'",
      [bookingId],
    );
    expect(share).toEqual([{ amount: "400.00" }]);
    expect(await cancellation(bookingId)).toHaveLength(0);
  });
});

describe("provider suspension", () => {
  const action = (act: string, code: string | null, reason: string | null) =>
    tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_provider_onboarding_action($1, $2, $3, $4, NULL)",
      [IDS.otherProvider, act, code, reason],
    );
  async function listIds(filter: string): Promise<string[]> {
    const r = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.admin_providers_list(NULL, $1, NULL, 300, 0) AS r",
      [filter],
    );
    expect(r.error).toBeUndefined();
    const items = (r.rows?.[0]?.r as { items: { id: string }[] }).items;
    return items.map((i) => i.id);
  }

  it("suspend notifies with the reason, the list files it under «موقوف», unsuspend notifies", async () => {
    expect(await listIds("verified")).toContain(IDS.otherProvider);

    const suspended = await action("suspend", "policy", "تأخر متكرر عن المواعيد");
    expect(suspended.error).toBeUndefined();

    const notes = await notificationsFor(IDS.otherProviderUser, "provider_suspended");
    expect(notes).toHaveLength(1);
    expect(notes[0].category).toBe("provider");
    expect(notes[0].body_ar).toContain("تأخر متكرر عن المواعيد");
    expect(notes[0].body_en).toContain("تأخر متكرر عن المواعيد");
    expectCleanArabic(notes[0]);

    expect(await listIds("suspended")).toEqual([IDS.otherProvider]);
    expect(await listIds("pending")).not.toContain(IDS.otherProvider);
    expect(await listIds("verified")).not.toContain(IDS.otherProvider);

    expect((await action("unsuspend", null, null)).error).toBeUndefined();
    const back = await notificationsFor(IDS.otherProviderUser, "provider_unsuspended");
    expect(back).toHaveLength(1);
    expect(back[0].deep_link).toBe("/pro");
    expectCleanArabic(back[0]);
    expect(await listIds("suspended")).not.toContain(IDS.otherProvider);
  });
});
