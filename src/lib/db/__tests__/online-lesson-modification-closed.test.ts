import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
       SELECT id, 'customer', start_at - interval '5 minutes', 'poll'
       FROM public.bookings WHERE id = $1
       UNION ALL
       SELECT id, 'provider', start_at - interval '4 minutes', 'poll'
       FROM public.bookings WHERE id = $1`,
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

async function expectCancelRefused(bookingId: string, userId: string, reasonId: string) {
  const cancel = await tryAsUser(db, userId, "SELECT public.cancel_booking($1, $2, NULL)", [
    bookingId,
    reasonId,
  ]);
  expect(cancel.ok).toBe(false);
  expect(cancel.error).toMatch(MODIFICATION_CLOSED);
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

async function ledgerSum(bookingId: string, kind: string) {
  const rows = await queryRows<{ n: string; s: string }>(
    db,
    `SELECT count(*)::text AS n, COALESCE(sum(amount), 0)::text AS s
     FROM public.provider_ledger_entries WHERE booking_id = $1 AND kind = $2`,
    [bookingId, kind],
  );
  return { count: Number(rows[0]!.n), sum: Number(rows[0]!.s) };
}

async function fundedTotal(paymentId: string) {
  const rows = await queryRows<{ f: string }>(
    db,
    "SELECT public.payment_checkout_funded_total(p)::text AS f FROM public.payments p WHERE id = $1",
    [paymentId],
  );
  return Number(rows[0]!.f);
}

async function paymentStatus(paymentId: string) {
  const rows = await queryRows<{ status: string }>(
    db,
    "SELECT status::text AS status FROM public.payments WHERE id = $1",
    [paymentId],
  );
  return rows[0]?.status;
}

async function insertEventMinutesFromStart(
  bookingId: string,
  participant: "customer" | "provider",
  joinedMin: number,
  leftMin: number | null,
) {
  const leftSql =
    leftMin === null ? "NULL" : `(b.start_at + (${leftMin} * interval '1 minute'))`;
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.session_events (booking_id, participant, joined_at, left_at, source)
       SELECT b.id, $2, b.start_at + ($3::int * interval '1 minute'), ${leftSql}, 'webhook'
       FROM public.bookings b WHERE b.id = $1`,
      [bookingId, participant, joinedMin],
    ),
  );
}

async function resolveSessions() {
  await asServiceRole(db, () => db.query("SELECT public.resolve_online_session_bookings()"));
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

afterEach(async () => {
  await db.exec(NET_HTTP_POST_RESTORE);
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

    const cancel = await tryAsUser(
      db,
      IDS.providerUser,
      "SELECT public.cancel_booking($1, $2, NULL)",
      [bookingId, providerReason],
    );
    expect(cancel.ok).toBe(false);
    expect(cancel.error).toMatch(MODIFICATION_CLOSED);
  });

  it("still lets an admin cancel during the lesson", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await makeOnlineInLesson(bookingId);
    await capturePaymob(bookingId);

    const cancel = await tryAsUser(
      db,
      IDS.adminUser,
      "SELECT public.cancel_booking($1, $2, 'admin')",
      [bookingId, adminReason],
    );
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
      `SELECT public.request_reschedule(
         $1,
         now() + interval '2 days',
         now() + interval '2 days' + interval '1 hour',
         'test'
       )`,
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

  it("ignores joins before the 10-minute prestart window", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
      UPDATE public.bookings
      SET service_mode = 'online',
          start_at = now() + interval '2 days',
          end_at = now() + interval '2 days' + interval '1 hour'
      WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
    `);
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.session_events (booking_id, participant, joined_at, source)
         VALUES ($1, 'customer', now(), 'poll'),
                ($1, 'provider', now(), 'poll')`,
        [bookingId],
      ),
    );
    expect(await modificationClosed(bookingId)).toBe(false);
  });

  it("still allows declining or withdrawing a pending reschedule after start", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "pending" });
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
      UPDATE public.bookings
      SET service_mode = 'online',
          start_at = now() - interval '30 minutes',
          end_at = now() + interval '30 minutes'
      WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
    `);
    expect(await modificationClosed(bookingId)).toBe(false);

    const request = await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.booking_reschedule_requests (
           booking_id, original_start_at, original_end_at, proposed_start_at, proposed_end_at,
           requested_by, request_reason
         )
         SELECT id, start_at, end_at, start_at + interval '1 day', end_at + interval '1 day', customer_id, 'seed'
         FROM public.bookings WHERE id = $1
         RETURNING id`,
        [bookingId],
      ),
    );
    const requestId = (request.rows[0] as { id: string }).id;

    const reject = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.respond_reschedule($1, 'reject', 'not today')`,
      [requestId],
    );
    expect(reject.error).toBeUndefined();

    const request2 = await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.booking_reschedule_requests (
           booking_id, original_start_at, original_end_at, proposed_start_at, proposed_end_at,
           requested_by, request_reason, status
         )
         SELECT id, start_at, end_at, start_at + interval '1 day', end_at + interval '1 day', customer_id, 'seed', 'pending'
         FROM public.bookings WHERE id = $1
         RETURNING id`,
        [bookingId],
      ),
    );
    const requestId2 = (request2.rows[0] as { id: string }).id;
    const withdraw = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.cancel_reschedule_request($1)`,
      [requestId2],
    );
    expect(withdraw.error).toBeUndefined();
  });
});

describe("online session room close tickets (#1086)", () => {
  it("claims a valid ticket once and rejects bad tickets", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const otherId = randomUUID();
    const inserted = await asServiceRole(db, () =>
      db.query<{ id: string }>(
        `INSERT INTO public.online_session_room_close_tickets (booking_id)
         VALUES ($1) RETURNING id`,
        [bookingId],
      ),
    );
    const ticket = inserted.rows[0]!.id;

    const miss = await queryRows<{ ok: boolean }>(
      db,
      "SELECT public.claim_online_session_room_close_ticket($1, $2) AS ok",
      [randomUUID(), bookingId],
    );
    expect(miss[0]?.ok).toBe(false);

    const wrongBooking = await queryRows<{ ok: boolean }>(
      db,
      "SELECT public.claim_online_session_room_close_ticket($1, $2) AS ok",
      [ticket, otherId],
    );
    expect(wrongBooking[0]?.ok).toBe(false);

    const ok = await queryRows<{ ok: boolean }>(
      db,
      "SELECT public.claim_online_session_room_close_ticket($1, $2) AS ok",
      [ticket, bookingId],
    );
    expect(ok[0]?.ok).toBe(true);

    const again = await queryRows<{ ok: boolean }>(
      db,
      "SELECT public.claim_online_session_room_close_ticket($1, $2) AS ok",
      [ticket, bookingId],
    );
    expect(again[0]?.ok).toBe(false);

    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.online_session_room_close_tickets
         SET created_at = now() - interval '3 minutes' WHERE id = $1`,
        [ticket],
      ),
    );
    const fresh = await asServiceRole(db, () =>
      db.query<{ id: string }>(
        `INSERT INTO public.online_session_room_close_tickets (booking_id) VALUES ($1) RETURNING id`,
        [bookingId],
      ),
    );
    const expiredId = fresh.rows[0]!.id;
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.online_session_room_close_tickets
         SET created_at = now() - interval '5 minutes' WHERE id = $1`,
        [expiredId],
      ),
    );
    const expired = await queryRows<{ ok: boolean }>(
      db,
      "SELECT public.claim_online_session_room_close_ticket($1, $2) AS ok",
      [expiredId, bookingId],
    );
    expect(expired[0]?.ok).toBe(false);
  });

  it("still cancels the booking when net.http_post fails", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
      UPDATE public.bookings
      SET service_mode = 'online',
          start_at = now() + interval '2 days',
          end_at = now() + interval '2 days' + interval '1 hour',
          price_total = 200
      WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
    `);
    await capturePaymob(bookingId);
    await db.exec(NET_HTTP_POST_STUB);

    const cancel = await tryAsUser(db, IDS.customer, "SELECT public.cancel_booking($1, $2, NULL)", [
      bookingId,
      customerReason,
    ]);
    expect(cancel.error).toBeUndefined();
    const row = await queryRows<{ status: string }>(
      db,
      "SELECT status::text AS status FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(row[0]?.status).toBe("cancelled");
  });
});

describe("admin_set_booking_status room close (#1086)", () => {
  it("creates a room-close ticket when an admin cancels an online booking", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
      UPDATE public.bookings
      SET service_mode = 'online',
          start_at = now() + interval '2 days',
          end_at = now() + interval '2 days' + interval '1 hour'
      WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
    `);
    const r = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_set_booking_status($1, 'cancelled'::public.booking_status, 'contract test')`,
      [bookingId],
    );
    expect(r.error).toBeUndefined();
    const tickets = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.online_session_room_close_tickets WHERE booking_id = $1`,
      [bookingId],
    );
    expect(Number(tickets[0]?.n)).toBeGreaterThanOrEqual(1);
  });
});

describe("online lesson money when cancel is closed (#1086)", () => {
  async function paidLessonPastEnd(): Promise<{ bookingId: string; paymobId: string }> {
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
    const pay = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.payments WHERE booking_id = $1 ORDER BY created_at DESC LIMIT 1",
      [bookingId],
    );
    return { bookingId, paymobId: pay[0]!.id };
  }

  it("settles tutor absent after cancel is refused (wallet + payment + ledger)", async () => {
    const { bookingId, paymobId } = await paidLessonPastEnd();
    const funded = await fundedTotal(paymobId);
    await insertEventMinutesFromStart(bookingId, "customer", 0, 60);
    await expectCancelRefused(bookingId, IDS.customer, customerReason);

    await resolveSessions();
    const row = await queryRows<{ status: string; outcome: string | null; party: string | null }>(
      db,
      `SELECT status::text AS status, online_session_outcome AS outcome, no_show_party::text AS party
       FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(row[0]?.outcome).toBe("provider_absent");
    expect(row[0]?.status).toBe("no_show");
    expect(row[0]?.party).toBe("provider");
    const refund = await walletEntries(bookingId, "online_no_show_refund");
    expect(refund.count).toBe(1);
    expect(refund.sum).toBeCloseTo(funded, 2);
    expect((await ledgerSum(bookingId, "online_provider_share")).count).toBe(0);
    expect(await paymentStatus(paymobId)).toBe("refunded");
  });

  it("settles customer absent after cancel is refused", async () => {
    const { bookingId, paymobId } = await paidLessonPastEnd();
    const funded = await fundedTotal(paymobId);
    const feeCap = Number(
      (await queryRows<{ f: string }>(db, "SELECT public.cancellation_fee_for_total(200, 'online')::text AS f"))[0]!
        .f,
    );
    const fee = Math.min(feeCap, funded);
    await insertEventMinutesFromStart(bookingId, "provider", 0, 60);
    await expectCancelRefused(bookingId, IDS.customer, customerReason);

    await resolveSessions();
    const row = await queryRows<{ status: string; outcome: string | null; party: string | null }>(
      db,
      `SELECT status::text AS status, online_session_outcome AS outcome, no_show_party::text AS party
       FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(row[0]?.outcome).toBe("customer_absent");
    expect(row[0]?.status).toBe("no_show");
    expect(row[0]?.party).toBe("customer");
    const share = await ledgerSum(bookingId, "cancellation_fee_provider_share");
    if (fee > 0) {
      expect(share.count).toBe(1);
      expect(share.sum).toBeCloseTo(fee, 2);
    }
    const refund = await walletEntries(bookingId, "online_no_show_refund");
    const credit = funded - fee;
    if (credit > 0) {
      expect(refund.count).toBe(1);
      expect(refund.sum).toBeCloseTo(credit, 2);
    }
    expect(refund.sum + share.sum).toBeCloseTo(funded, 2);
    expect((await ledgerSum(bookingId, "online_provider_share")).count).toBe(0);
  });

  it("settles both absent after cancel is refused", async () => {
    const { bookingId, paymobId } = await paidLessonPastEnd();
    const funded = await fundedTotal(paymobId);
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO public.session_events (booking_id, participant, joined_at, left_at, source)
         SELECT id, 'customer', start_at, start_at, 'webhook' FROM public.bookings WHERE id = $1`,
        [bookingId],
      ),
    );
    await expectCancelRefused(bookingId, IDS.customer, customerReason);
    await resolveSessions();
    const row = await queryRows<{ status: string; outcome: string | null }>(
      db,
      "SELECT status::text AS status, online_session_outcome AS outcome FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(row[0]?.outcome).toBe("both_absent");
    expect(row[0]?.status).toBe("cancelled");
    const refund = await walletEntries(bookingId, "online_no_show_refund");
    expect(refund.count).toBe(1);
    expect(refund.sum).toBeCloseTo(funded, 2);
    expect((await ledgerSum(bookingId, "online_provider_share")).count).toBe(0);
    expect(await paymentStatus(paymobId)).toBe("refunded");
  });

  it("sends a short student visit to admin review after cancel is refused", async () => {
    const { bookingId, paymobId } = await paidLessonPastEnd();
    await insertEventMinutesFromStart(bookingId, "customer", 0, 3);
    await insertEventMinutesFromStart(bookingId, "provider", 0, 60);
    await expectCancelRefused(bookingId, IDS.customer, customerReason);
    await resolveSessions();
    const row = await queryRows<{ outcome: string | null; status: string }>(
      db,
      "SELECT online_session_outcome AS outcome, status::text AS status FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(row[0]?.outcome).toBe("admin_review_overlap");
    expect(row[0]?.status).toBe("confirmed");
    expect((await walletEntries(bookingId, "online_no_show_refund")).count).toBe(0);
    expect(await paymentStatus(paymobId)).toBe("captured");
  });

  it("opens admin review with no wallet movement when attendance evidence is missing", async () => {
    const { bookingId, paymobId } = await paidLessonPastEnd();
    await expectCancelRefused(bookingId, IDS.customer, customerReason);
    await resolveSessions();
    const row = await queryRows<{ outcome: string | null; status: string }>(
      db,
      "SELECT online_session_outcome AS outcome, status::text AS status FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(row[0]?.outcome).toBe("admin_review_no_events");
    expect(row[0]?.status).toBe("confirmed");
    expect((await walletEntries(bookingId, "online_no_show_refund")).count).toBe(0);
    expect(await paymentStatus(paymobId)).toBe("captured");
    const reviews = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.online_session_admin_reviews WHERE booking_id = $1 AND status = 'open'`,
      [bookingId],
    );
    expect(Number(reviews[0]?.n)).toBe(1);
  });
});
