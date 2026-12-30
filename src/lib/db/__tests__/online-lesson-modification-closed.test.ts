import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";

let db: PGlite;
let customerReason: string;
let providerReason: string;
let adminReason: string;

const MODIFICATION_CLOSED = /ONLINE_LESSON_MODIFICATION_CLOSED/i;

async function makeOnlineInLesson(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings
    SET service_mode = 'online',
        status = 'confirmed',
        start_at = now() - interval '20 minutes',
        end_at = now() + interval '40 minutes',
        online_session_outcome = NULL,
        price_total = 200,
        price_provider_net = 160
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function capturePaymob(bookingId: string) {
  await asServiceRole(db, () =>
    db.exec(`UPDATE public.payment_methods SET is_active = true WHERE code = 'paymob'`),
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
         payment_method_type, payment_method_code, method, currency, metadata
       )
       SELECT $1, b.id, b.customer_id, b.price_total, 'pending', $3, 'online', 'paymob', 'paymob', 'EGP', '{}'::jsonb
       FROM public.bookings b WHERE b.id = $2`,
      [paymobId, bookingId, method[0]!.id],
    ),
  );
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
    `),
  );
}

async function joinBoth(bookingId: string) {
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.session_events (booking_id, participant, joined_at, source)
       VALUES ($1, 'customer', now() - interval '5 minutes', 'poll'),
              ($1, 'provider', now() - interval '4 minutes', 'poll')`,
      [bookingId],
    ),
  );
}

async function modificationClosed(bookingId: string) {
  const r = await tryAsUser(
    db,
    IDS.customer,
    "SELECT public.online_lesson_modification_closed_for_party($1) AS closed",
    [bookingId],
  );
  expect(r.error).toBeUndefined();
  return Boolean(r.rows?.[0]?.closed);
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  const reasons = await queryRows<{ code: string; id: string }>(
    db,
    "SELECT code, id FROM public.cancellation_reasons WHERE code IN ('customer_change_of_plans', 'provider_emergency')",
  );
  customerReason = reasons.find((r) => r.code === "customer_change_of_plans")!.id;
  providerReason = reasons.find((r) => r.code === "provider_emergency")!.id;
  const admin = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.cancellation_reasons
     WHERE is_active AND actor_type IN ('admin', 'any')
       AND 'confirmed' = ANY(applicable_statuses)
     ORDER BY display_order LIMIT 1`,
  );
  adminReason = admin[0]!.id;
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("online lesson cancel and reschedule close (#1086)", () => {
  it("blocks the customer from cancelling during an in-progress online lesson", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnlineInLesson(bookingId);
    await capturePaymob(bookingId);
    expect(await modificationClosed(bookingId)).toBe(true);

    const cancel = await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      customerReason,
    ]);
    expect(cancel.ok).toBe(false);
    expect(cancel.error).toMatch(MODIFICATION_CLOSED);
  });

  it("blocks the tutor from cancelling during an in-progress online lesson", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnlineInLesson(bookingId);
    await capturePaymob(bookingId);

    const cancel = await tryAsUser(db, IDS.providerUser, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      providerReason,
    ]);
    expect(cancel.ok).toBe(false);
    expect(cancel.error).toMatch(MODIFICATION_CLOSED);
  });

  it("still lets an admin cancel during the lesson", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnlineInLesson(bookingId);
    await capturePaymob(bookingId);

    const cancel = await tryAsUser(db, IDS.adminUser, "SELECT public.cancel_booking($1, $2, 'admin')", [
      bookingId,
      adminReason,
    ]);
    expect(cancel.error).toBeUndefined();
    const row = await queryRows<{ status: string }>(
      db,
      "SELECT status::text AS status FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(row[0]?.status).toBe("cancelled");
  });

  it("allows cancel before start when only one side has joined", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
      UPDATE public.bookings
      SET service_mode = 'online',
          start_at = now() + interval '2 hours',
          end_at = now() + interval '3 hours',
          price_total = 200
      WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
    `);
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.session_events (booking_id, participant, joined_at, source)
         VALUES ($1, 'customer', now(), 'poll')`,
        [bookingId],
      ),
    );
    expect(await modificationClosed(bookingId)).toBe(false);

    const cancel = await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      customerReason,
    ]);
    expect(cancel.error).toBeUndefined();
  });

  it("closes cancel once both have joined, even before start_at", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
      UPDATE public.bookings
      SET service_mode = 'online',
          start_at = now() + interval '8 minutes',
          end_at = now() + interval '68 minutes',
          price_total = 200
      WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
    `);
    await joinBoth(bookingId);
    expect(await modificationClosed(bookingId)).toBe(true);

    const cancel = await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      customerReason,
    ]);
    expect(cancel.ok).toBe(false);
    expect(cancel.error).toMatch(MODIFICATION_CLOSED);
  });

  it("blocks reschedule request and accept from the same moment", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnlineInLesson(bookingId);

    const request = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.request_reschedule($1, now() + interval '2 days', now() + interval '2 days' + interval '2 hours', 'test')`,
      [bookingId],
    );
    expect(request.ok).toBe(false);
    expect(request.error).toMatch(MODIFICATION_CLOSED);

    const openReq = await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.booking_reschedule_requests (
           booking_id, original_start_at, original_end_at, proposed_start_at, proposed_end_at, requested_by, request_reason
         )
         SELECT id, start_at, end_at, start_at + interval '1 day', end_at + interval '1 day', customer_id, 'seed'
         FROM public.bookings WHERE id = $1
         RETURNING id`,
        [bookingId],
      ),
    );
    const requestId = (openReq.rows[0] as { id: string }).id;

    const accept = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.respond_reschedule($1, 'accept', NULL, NULL, NULL)`,
      [requestId],
    );
    expect(accept.ok).toBe(false);
    expect(accept.error).toMatch(MODIFICATION_CLOSED);
  });
});

describe("online lesson money when cancel is closed (#1086)", () => {
  async function paidLessonPastEnd() {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
      UPDATE public.bookings
      SET service_mode = 'online',
          start_at = now() - interval '2 hours',
          end_at = now() - interval '1 hour',
          online_session_outcome = NULL,
          price_total = 200,
          price_provider_net = 160
      WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
    `);
    await capturePaymob(bookingId);
    return bookingId;
  }

  it("settles tutor absent without needing cancel after the lesson", async () => {
    const bookingId = await paidLessonPastEnd();
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.session_events (booking_id, participant, joined_at, left_at)
         SELECT id, 'customer', start_at, end_at FROM public.bookings WHERE id = $1`,
        [bookingId],
      ),
    );
    const blocked = await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      customerReason,
    ]);
    expect(blocked.ok).toBe(false);

    await asServiceRole(db, () => db.query("SELECT public.resolve_online_session_bookings()"));
    const row = await queryRows<{ status: string; outcome: string | null }>(
      db,
      "SELECT status::text AS status, online_session_outcome AS outcome FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(row[0]?.outcome).toBe("provider_absent");
    expect(row[0]?.status).toBe("no_show");
    const refund = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.customer_wallet_entries
       WHERE booking_id = $1 AND reason = 'online_no_show_refund'`,
      [bookingId],
    );
    expect(Number(refund[0]?.n)).toBe(1);
  });

  it("opens admin review when attendance evidence is missing", async () => {
    const bookingId = await paidLessonPastEnd();
    await asServiceRole(db, () => db.query("SELECT public.resolve_online_session_bookings()"));
    const reviews = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.online_session_admin_reviews WHERE booking_id = $1 AND status = 'open'`,
      [bookingId],
    );
    expect(Number(reviews[0]?.n)).toBe(1);
    const wallet = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.customer_wallet_entries WHERE booking_id = $1`,
      [bookingId],
    );
    expect(Number(wallet[0]?.n)).toBe(0);
  });
});