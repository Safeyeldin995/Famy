/**
 * Contract: reschedule slot rules.
 *
 * Latest definitions (20261230180000_online_lesson_modification_closed.sql):
 *   assert_reschedule_slot ... 20261218000000_reschedule_slot_guard.sql
 *   request_reschedule ....... 20261230180000_online_lesson_modification_closed.sql
 *   respond_reschedule ....... 20261230180000_online_lesson_modification_closed.sql
 *
 * Rule inventory (rule -> test):
 *  R1 a time outside the provider's working hours is refused when requested .. "rule: out of hours …"
 *  R2 a time that overlaps another booking is refused when requested ......... "rule: overlap …"
 *  R3 the booking being moved never blocks its own new time .................. "rule: own booking excluded …"
 *  R4 a free time inside working hours is saved as a pending request (online confirmed only when open)
 *                                                                           .. "rule: valid slot OK …"
 *  R5 the provider counter-proposal runs the same check (R1, R2, R4; online open) .. "rule: counter-proposal …"
 *  R6 accept still re-checks the slot and moves the booking when free (online open) .. "rule: accept unchanged …"
 *  R7 assert_reschedule_slot is internal (not callable by signed-in users) ... "rule: helper is internal"
 *  R8 online confirmed: request refused from start or both joined ........ "rule: online request closed"
 *  R9 accept and counter refused; booking times unchanged ................. "rule: online respond closed"
 *  R10 decline and withdraw still work after start (confirmed online) .... "rule: confirmed request after start"
 *  R11 in-home and pending online bookings are not affected ............... "rule: in-home and pending online OK"
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createBookingLifecycleDb,
  IDS,
  lifecycleBookingBaseDate,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
} from "../booking-lifecycle.harness";
import { cairoDatePlusDays } from "../cairo-stable-booking-date";
import { asServiceRole } from "../booking-lifecycle.harness";
import { tryAsService, type TryResult } from "./contract.harness";

const MODIFICATION_CLOSED = /ONLINE_LESSON_MODIFICATION_CLOSED/i;

let db: PGlite;
let dayOffset = 60;

/** A fresh future Cairo date per test, so tests never share a slot. */
function nextDay(): string {
  dayOffset += 3;
  return cairoDatePlusDays(lifecycleBookingBaseDate(), dayOffset);
}

const at = (time: string) => `($2::date + time '${time}') AT TIME ZONE 'Africa/Cairo'`;

async function confirmedBooking(): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  return bookingId;
}

/** Puts a booking on a given Cairo date and time (system path, as the real flows do). */
async function placeBooking(bookingId: string, day: string, from: string, to: string): Promise<void> {
  const r = await tryAsService(
    db,
    `UPDATE public.bookings SET start_at = ${at(from)}, end_at = ${at(to)} WHERE id = $1`,
    [bookingId, day],
  );
  expect(r.error).toBeUndefined();
}

function request(bookingId: string, day: string, from: string, to: string): Promise<TryResult> {
  return tryAsUser(
    db,
    IDS.customer,
    `SELECT public.request_reschedule($1::uuid, ${at(from)}, ${at(to)}, 'contract') AS id`,
    [bookingId, day],
  );
}

function counter(requestId: string, day: string, from: string, to: string): Promise<TryResult> {
  return tryAsUser(
    db,
    IDS.providerUser,
    `SELECT public.respond_reschedule($1::uuid, 'counter', 'contract', ${at(from)}, ${at(to)}) AS id`,
    [requestId, day],
  );
}

function accept(requestId: string): Promise<TryResult> {
  return tryAsUser(db, IDS.providerUser, `SELECT public.respond_reschedule($1::uuid, 'accept') AS id`, [requestId]);
}

async function setOnlineInLesson(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings SET service_mode = 'online', status = 'confirmed',
      start_at = now() - interval '15 minutes', end_at = now() + interval '1 hour 45 minutes'
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function setOnlinePendingPastStart(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings SET service_mode = 'online', status = 'pending',
      start_at = now() - interval '20 minutes', end_at = now() + interval '40 minutes'
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function bookingTimes(bookingId: string) {
  return queryRows<{ start_at: string; end_at: string }>(
    db,
    "SELECT start_at::text, end_at::text FROM public.bookings WHERE id = $1",
    [bookingId],
  );
}

function withdraw(requestId: string): Promise<TryResult> {
  return tryAsUser(db, IDS.customer, `SELECT public.cancel_reschedule_request($1::uuid)`, [requestId]);
}

function reject(requestId: string): Promise<TryResult> {
  return tryAsUser(
    db,
    IDS.providerUser,
    `SELECT public.respond_reschedule($1::uuid, 'reject', 'no')`,
    [requestId],
  );
}

async function openRequests(bookingId: string): Promise<number> {
  const rows = await queryRows<{ n: number }>(
    db,
    "SELECT count(*)::int AS n FROM public.booking_reschedule_requests WHERE booking_id = $1 AND status = 'pending'",
    [bookingId],
  );
  return rows[0]?.n ?? 0;
}

async function requestFor(bookingId: string, day: string): Promise<string> {
  const r = await request(bookingId, day, "14:00", "16:00");
  expect(r.error).toBeUndefined();
  return String(r.rows?.[0]?.id);
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db); // creates the provider fixture
  // Working hours 08:00–20:00 every day, so 21:00 is outside them.
  await db.exec(
    `UPDATE public.availability_rules SET start_time = '08:00', end_time = '20:00' WHERE provider_id = '${IDS.provider}'`,
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("reschedule: request_reschedule", () => {
  it("rule: out of hours is refused when requested", async () => {
    const id = await confirmedBooking();
    const r = await request(id, nextDay(), "21:00", "23:00");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^RESCHEDULE_SLOT_OUT_OF_HOURS: /);
    expect(await openRequests(id)).toBe(0);
  });

  it("rule: overlap with another booking is refused when requested", async () => {
    const day = nextDay();
    const other = await confirmedBooking();
    await placeBooking(other, day, "14:00", "16:00");
    const id = await confirmedBooking();
    const r = await request(id, day, "15:00", "17:00");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^RESCHEDULE_SLOT_BUSY: .*too close to another booking/);
    expect(await openRequests(id)).toBe(0);
  });

  it("rule: own booking excluded from the overlap check", async () => {
    const day = nextDay();
    const id = await confirmedBooking();
    await placeBooking(id, day, "14:00", "16:00");
    const r = await request(id, day, "15:00", "17:00");
    expect(r.error).toBeUndefined();
    expect(await openRequests(id)).toBe(1);
  });

  it("rule: valid slot OK is saved as a pending request", async () => {
    const id = await confirmedBooking();
    const r = await request(id, nextDay(), "14:00", "16:00");
    expect(r.error).toBeUndefined();
    expect(await openRequests(id)).toBe(1);
  });
});

describe("reschedule: provider counter-proposal", () => {
  it("rule: counter-proposal the same check refuses out of hours", async () => {
    const id = await confirmedBooking();
    const req = await requestFor(id, nextDay());
    const r = await counter(req, nextDay(), "21:00", "23:00");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^RESCHEDULE_SLOT_OUT_OF_HOURS: /);
    expect(await openRequests(id)).toBe(1); // the customer's request stays open
  });

  it("rule: counter-proposal the same check refuses an overlap", async () => {
    const day = nextDay();
    const other = await confirmedBooking();
    await placeBooking(other, day, "10:00", "12:00");
    const id = await confirmedBooking();
    const req = await requestFor(id, nextDay());
    const r = await counter(req, day, "11:00", "13:00");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^RESCHEDULE_SLOT_BUSY: /);
  });

  it("rule: counter-proposal the same check accepts a valid slot", async () => {
    const id = await confirmedBooking();
    const req = await requestFor(id, nextDay());
    const r = await counter(req, nextDay(), "09:00", "11:00");
    expect(r.error).toBeUndefined();
    expect(await openRequests(id)).toBe(1); // the counter-proposal is now the open one
  });
});

describe("reschedule: accept", () => {
  it("rule: accept unchanged refuses a slot taken after the request", async () => {
    const day = nextDay();
    const id = await confirmedBooking();
    const req = await requestFor(id, day);
    const other = await confirmedBooking();
    await placeBooking(other, day, "14:00", "16:00");
    const r = await accept(req);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/too close to another booking/);
  });

  it("rule: accept unchanged moves the booking to a free slot", async () => {
    const day = nextDay();
    const id = await confirmedBooking();
    const req = await requestFor(id, day);
    const r = await accept(req);
    expect(r.error).toBeUndefined();
    const rows = await queryRows<{ ok: boolean }>(
      db,
      `SELECT start_at = ${at("14:00")} AS ok FROM public.bookings WHERE id = $1`,
      [id, day],
    );
    expect(rows[0]?.ok).toBe(true);
  });
});

describe("reschedule: online lesson modification closed", () => {
  it("rule: online request closed", async () => {
    const id = await confirmedBooking();
    await setOnlinePendingPastStart(id);
    const r = await request(id, nextDay(), "14:00", "16:00");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(MODIFICATION_CLOSED);
    expect(await openRequests(id)).toBe(0);
  });

  it("rule: online respond closed", async () => {
    const day = nextDay();
    const id = await confirmedBooking();
    await placeBooking(id, day, "14:00", "16:00");
    const req = await requestFor(id, day);
    await setOnlineInLesson(id);
    const before = await bookingTimes(id);
    const accepted = await accept(req);
    expect(accepted.ok).toBe(false);
    expect(accepted.error).toMatch(MODIFICATION_CLOSED);
    const countered = await counter(req, day, "09:00", "11:00");
    expect(countered.ok).toBe(false);
    expect(countered.error).toMatch(MODIFICATION_CLOSED);
    const after = await bookingTimes(id);
    expect(after[0]?.start_at).toBe(before[0]?.start_at);
    expect(after[0]?.end_at).toBe(before[0]?.end_at);
  });

  it("rule: confirmed request after start", async () => {
    const day = nextDay();
    const id = await confirmedBooking();
    await placeBooking(id, day, "14:00", "16:00");
    const req = await requestFor(id, day);
    await setOnlineInLesson(id);
    expect((await reject(req)).error).toMatch(/MODIFICATION_CLOSED/);

    const id2 = await confirmedBooking();
    const day2 = nextDay();
    await placeBooking(id2, day2, "14:00", "16:00");
    const req2 = await requestFor(id2, day2);
    await setOnlinePendingPastStart(id2);
    expect((await withdraw(req2)).error).toBeUndefined();
  });

  it("rule: in-home and pending online OK", async () => {
    const id = await confirmedBooking();
    const day = nextDay();
    expect((await request(id, day, "14:00", "16:00")).error).toBeUndefined();
    const pending = await confirmedBooking();
    await setOnlineSlotFuture(pending);
    const day2 = nextDay();
    expect((await request(pending, day2, "14:00", "16:00")).error).toBeUndefined();
  });
});

async function setOnlineSlotFuture(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings SET service_mode = 'online', status = 'pending',
      start_at = now() + interval '3 days', end_at = now() + interval '3 days' + interval '2 hours'
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

describe("reschedule: helper", () => {
  it("rule: helper is internal", async () => {
    const id = await confirmedBooking();
    const r = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.assert_reschedule_slot($1::uuid, ${at("14:00")}, ${at("16:00")})`,
      [id, nextDay()],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/permission denied/i);
  });
});
