/**
 * Contract: provider_busy_ranges (the busy times the slot pickers hide).
 *
 * Latest definition:
 *   provider_busy_ranges .. 20261217230000_provider_busy_ranges_exclude_booking.sql:10
 *
 * Rule inventory (rule -> test):
 *  provider_busy_ranges
 *   P1 returns active bookings of the provider overlapping [from, to), times only
 *                                                   "rule: active overlapping bookings are busy"
 *   P2 cancelled bookings are not busy ............. "rule: cancelled bookings are not busy"
 *   P3 the 3-argument call still works (default NULL exclude)
 *                                                   "rule: existing three-argument callers are unchanged"
 *   P4 p_exclude_booking_id hides the booking being moved for its customer and its provider
 *                                                   "rule: the booking being rescheduled is not busy for its own parties"
 *   P5 a stranger cannot hide someone else's booking
 *                                                   "rule: a stranger cannot exclude another booking"
 *   P6 guests cannot call it ....................... "rule: anon cannot call provider_busy_ranges"
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  IDS,
  asUser,
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
} from "../booking-lifecycle.harness";

const STRANGER = "00000000-0000-0000-0000-000000000002";

describe("provider_busy_ranges contract", () => {
  let db: PGlite;
  let bookingId: string;
  let range: { start_at: string; end_at: string };

  const busy = (user: string, exclude?: string | null) =>
    asUser(db, user, () =>
      queryRows<{ start_at: string }>(
        db,
        exclude === undefined
          ? `SELECT start_at::text FROM public.provider_busy_ranges($1::uuid, $2::timestamptz, $3::timestamptz)`
          : `SELECT start_at::text FROM public.provider_busy_ranges($1::uuid, $2::timestamptz, $3::timestamptz, $4::uuid)`,
        exclude === undefined
          ? [IDS.provider, range.start_at, range.end_at]
          : [IDS.provider, range.start_at, range.end_at, exclude],
      ),
    );

  beforeAll(async () => {
    db = await createBookingLifecycleDb();
    await db.exec(`
      INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${STRANGER}', '{"full_name":"Stranger"}')
      ON CONFLICT (id) DO NOTHING;
    `);
    ({ bookingId } = await seedLifecycleBooking(db, { status: "confirmed" }));
    range = (
      await queryRows<{ start_at: string; end_at: string }>(
        db,
        `SELECT start_at::text, end_at::text FROM public.bookings WHERE id = $1`,
        [bookingId],
      )
    )[0]!;
  }, 120_000);

  afterAll(async () => {
    await db.close();
  });

  it("rule: active overlapping bookings are busy", async () => {
    const rows = await busy(STRANGER);
    expect(rows.map((r) => r.start_at)).toContain(range.start_at);
    expect(Object.keys(rows[0]!)).toEqual(["start_at"]);
  });

  it("rule: existing three-argument callers are unchanged", async () => {
    expect((await busy(IDS.customer)).length).toBeGreaterThan(0);
    expect((await busy(IDS.customer, null)).length).toBeGreaterThan(0);
  });

  it("rule: the booking being rescheduled is not busy for its own parties", async () => {
    expect((await busy(IDS.customer, bookingId)).map((r) => r.start_at)).not.toContain(range.start_at);
    expect((await busy(IDS.providerUser, bookingId)).map((r) => r.start_at)).not.toContain(range.start_at);
  });

  it("rule: a stranger cannot exclude another booking", async () => {
    expect((await busy(STRANGER, bookingId)).map((r) => r.start_at)).toContain(range.start_at);
  });

  it("rule: anon cannot call provider_busy_ranges", async () => {
    const rows = await queryRows<{ ok: boolean }>(
      db,
      `SELECT has_function_privilege('anon', 'public.provider_busy_ranges(uuid, timestamptz, timestamptz, uuid)', 'EXECUTE') AS ok`,
    );
    expect(rows[0]!.ok).toBe(false);
  });

  it("rule: cancelled bookings are not busy", async () => {
    // Test-only: skip the transition triggers to put the row straight into 'cancelled'.
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER USER;
      UPDATE public.bookings SET status = 'cancelled' WHERE id = '${bookingId}';
      ALTER TABLE public.bookings ENABLE TRIGGER USER;
    `);
    expect((await busy(STRANGER)).map((r) => r.start_at)).not.toContain(range.start_at);
  });
});
