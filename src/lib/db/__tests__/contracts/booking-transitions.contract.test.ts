/**
 * Contract: tg_validate_booking_transition (BEFORE UPDATE on bookings) and the
 * commission lock tg_lock_commission_regular_percent.
 *
 * Latest definitions:
 *   tg_validate_booking_transition ...... 20261212220000_round9_settings_merge_address_delete.sql:110
 *   tg_lock_commission_regular_percent .. 20261128160000_launch_offers.sql
 * Insert-time rules (tg_validate_booking_service) live in create-booking.contract.test.ts.
 *
 * Rule inventory (rule -> test):
 *  T1  provider steps: pending→confirmed, confirmed→on_the_way, on_the_way→arrived,
 *      arrival_confirmed→in_progress, in_progress→completion_requested ...... "rule: allowed <role> <from>→<to>"
 *  T2  customer steps: arrived→in_progress, arrived→arrival_confirmed,
 *      completion_requested→completed ........................................ "rule: allowed <role> <from>→<to>"
 *  T3  every other role/step pair is refused (42501) ......................... "rule: refused <role> <from>→<to>"
 *  T4  pending/confirmed → cancelled only through cancel_booking (all roles) .. "rule: direct cancel … is refused"
 *  T5  customer may cancel on_the_way/arrived only inside cancel_booking ..... "rule: customer late cancel needs the cancel flow"
 *  T6  no_show: other party, from on_the_way/arrived, inside the no-show flow  "rule: no_show …"
 *  T7  disputed: party, from an active step, inside the dispute flow ......... "rule: disputed …"
 *  T8  admin: override flow, dispute / no-show resolution, plain admin refused "rule: admin …"
 *  T9  online lessons have no travel steps ................................... "rule: online booking cannot go on_the_way"
 *  T10 parties, service, address, family member, all prices, promo frozen .... "rule: frozen field <name>"
 *  T11 schedule only through an accepted reschedule .......................... "rule: schedule change outside reschedule is refused"
 *  T12 session timestamps only through the session flow ...................... "rule: session timestamps cannot be written directly"
 *  T13 system auto-complete keeps every price ................................ "rule: auto-complete keeps the price snapshot"
 *  T14 commission regular percent is locked after insert ..................... "rule: commission regular percent is locked"
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  allowCompletionForBooking,
  bookingStatus,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
  type BookingStatus,
} from "../booking-lifecycle.harness";
import { tryAsService, type TryResult } from "./contract.harness";

let db: PGlite;

type Who = "customer" | "provider" | "admin" | "stranger";
const USER: Record<Who, string> = {
  customer: IDS.customer,
  provider: IDS.providerUser,
  admin: IDS.adminUser,
  stranger: IDS.otherProviderUser,
};

/** Status update as a user, with optional per-transaction flags the real RPCs set. */
async function move(
  who: Who,
  bookingId: string,
  to: BookingStatus,
  opts: { flags?: string[]; set?: string } = {},
): Promise<TryResult> {
  const flags = (opts.flags ?? []).map((f) => ` AND set_config('${f}', 'on', true) = 'on'`).join("");
  const r = await tryAsUser(
    db,
    USER[who],
    `UPDATE public.bookings SET status = $1::public.booking_status${opts.set ? `, ${opts.set}` : ""}
     WHERE id = $2${flags} RETURNING status::text AS status`,
    [to, bookingId],
  );
  if (r.ok && (r.rows?.length ?? 0) === 0) return { ok: false, error: "update matched no rows" };
  return r;
}

async function at(status: BookingStatus): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db, { status });
  return bookingId;
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

const ALLOWED: Array<[Who, BookingStatus, BookingStatus]> = [
  ["provider", "pending", "confirmed"],
  ["provider", "confirmed", "on_the_way"],
  ["provider", "on_the_way", "arrived"],
  ["provider", "arrival_confirmed", "in_progress"],
  ["provider", "in_progress", "completion_requested"],
  ["customer", "arrived", "in_progress"],
  ["customer", "arrived", "arrival_confirmed"],
  ["customer", "completion_requested", "completed"],
];

const REFUSED: Array<[Who, BookingStatus, BookingStatus]> = [
  ["customer", "pending", "confirmed"],
  ["customer", "confirmed", "on_the_way"],
  ["customer", "on_the_way", "arrived"],
  ["customer", "arrival_confirmed", "in_progress"],
  ["customer", "in_progress", "completion_requested"],
  ["customer", "in_progress", "completed"],
  ["provider", "arrived", "in_progress"],
  ["provider", "arrived", "arrival_confirmed"],
  ["provider", "completion_requested", "completed"],
  ["provider", "pending", "completed"],
  ["provider", "confirmed", "in_progress"],
  ["provider", "in_progress", "completed"],
  ["provider", "completed", "in_progress"],
  ["provider", "cancelled", "confirmed"],
  ["customer", "cancelled", "pending"],
  ["customer", "completed", "in_progress"],
  ["admin", "pending", "confirmed"],
  ["admin", "in_progress", "completed"],
];

describe("booking transitions: role matrix", () => {
  it.each(ALLOWED)("rule: allowed %s %s→%s", async (who, from, to) => {
    const id = await at(from);
    if (to === "completion_requested") await allowCompletionForBooking(db, id);
    if (to === "completed") {
      // The session window has ended (time-window guard), as in the real flow.
      await tryAsService(
        db,
        "UPDATE public.bookings SET start_at = now() - interval '3 hours', end_at = now() - interval '1 hour', session_started_at = now() - interval '3 hours', session_ended_at = now() - interval '1 hour' WHERE id = $1",
        [id],
      );
    }
    const r = await move(who, id, to);
    expect(r.error).toBeUndefined();
    expect(await bookingStatus(db, id)).toBe(to);
  });

  it.each(REFUSED)("rule: refused %s %s→%s", async (who, from, to) => {
    const id = await at(from);
    const r = await move(who, id, to);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not permitted|cannot|matched no rows|only/);
    expect(await bookingStatus(db, id)).toBe(from);
  });

  it("rule: refused stranger pending→confirmed (another provider's booking)", async () => {
    const id = await at("pending");
    expect((await move("stranger", id, "confirmed")).ok).toBe(false);
    expect(await bookingStatus(db, id)).toBe("pending");
  });
});

describe("booking transitions: cancel", () => {
  it.each([
    ["customer", "pending"],
    ["customer", "confirmed"],
    ["provider", "pending"],
    ["provider", "confirmed"],
    ["admin", "confirmed"],
  ] as Array<[Who, BookingStatus]>)("rule: direct cancel by %s from %s is refused", async (who, from) => {
    const id = await at(from);
    expect((await move(who, id, "cancelled")).error).toMatch(/only be cancelled through the cancel_booking/);
  });

  it("rule: customer late cancel needs the cancel flow", async () => {
    const id = await at("on_the_way");
    expect((await move("customer", id, "cancelled")).error).toMatch(/not permitted/);
    const inFlow = await move("customer", id, "cancelled", { flags: ["app.cancellation_in_progress"] });
    expect(inFlow.error).toBeUndefined();
    expect(await bookingStatus(db, id)).toBe("cancelled");
  });

  it("rule: provider cannot cancel after leaving, even inside the cancel flow", async () => {
    const id = await at("on_the_way");
    expect((await move("provider", id, "cancelled", { flags: ["app.cancellation_in_progress"] })).ok).toBe(false);
  });
});

describe("booking transitions: no_show and disputed", () => {
  it("rule: no_show by provider against the customer inside the no-show flow", async () => {
    const id = await at("arrived");
    const r = await move("provider", id, "no_show", {
      flags: ["app.no_show_in_progress"],
      set: "no_show_party = 'customer'",
    });
    expect(r.error).toBeUndefined();
  });

  it("rule: no_show by customer against the provider inside the no-show flow", async () => {
    const id = await at("on_the_way");
    const r = await move("customer", id, "no_show", {
      flags: ["app.no_show_in_progress"],
      set: "no_show_party = 'provider'",
    });
    expect(r.error).toBeUndefined();
  });

  it("rule: no_show outside the no-show flow is refused", async () => {
    const id = await at("arrived");
    expect((await move("provider", id, "no_show", { set: "no_show_party = 'customer'" })).ok).toBe(false);
  });

  it("rule: no_show against yourself is refused", async () => {
    const id = await at("arrived");
    const r = await move("provider", id, "no_show", { flags: ["app.no_show_in_progress"], set: "no_show_party = 'provider'" });
    expect(r.ok).toBe(false);
  });

  it("rule: no_show before the provider set off is refused", async () => {
    const id = await at("confirmed");
    const r = await move("provider", id, "no_show", { flags: ["app.no_show_in_progress"], set: "no_show_party = 'customer'" });
    expect(r.ok).toBe(false);
  });

  it("rule: disputed by a party during an active step inside the dispute flow", async () => {
    const id = await at("in_progress");
    expect((await move("customer", id, "disputed", { flags: ["app.dispute_in_progress"] })).error).toBeUndefined();
  });

  it("rule: disputed outside the dispute flow is refused", async () => {
    const id = await at("in_progress");
    expect((await move("customer", id, "disputed")).ok).toBe(false);
  });

  it("rule: disputed after completion is refused", async () => {
    const id = await at("completed");
    expect((await move("customer", id, "disputed", { flags: ["app.dispute_in_progress"] })).ok).toBe(false);
  });
});

describe("booking transitions: admin", () => {
  it("rule: admin override flow may move any status", async () => {
    const id = await at("pending");
    expect((await move("admin", id, "confirmed", { flags: ["app.admin_override_in_progress"] })).error).toBeUndefined();
  });

  it("rule: admin override flag does nothing for a non-admin", async () => {
    const id = await at("pending");
    expect((await move("customer", id, "confirmed", { flags: ["app.admin_override_in_progress"] })).ok).toBe(false);
  });

  it("rule: admin resolves a dispute only inside the resolution flow", async () => {
    const id = await at("disputed");
    expect((await move("admin", id, "cancelled")).ok).toBe(false);
    const r = await move("admin", id, "cancelled", { flags: ["app.dispute_resolution_in_progress"] });
    expect(r.error).toBeUndefined();
  });

  it("rule: admin resolves a no_show only inside the resolution flow", async () => {
    const id = await at("no_show");
    expect((await move("admin", id, "cancelled")).ok).toBe(false);
    const r = await move("admin", id, "cancelled", { flags: ["app.no_show_resolution_in_progress"] });
    expect(r.error).toBeUndefined();
  });
});

describe("booking transitions: frozen fields", () => {
  it("rule: online booking cannot go on_the_way", async () => {
    const id = await at("confirmed");
    await db.exec(`
      ALTER TABLE public.bookings DISABLE TRIGGER USER;
      UPDATE public.bookings SET service_mode = 'online' WHERE id = '${id}';
      ALTER TABLE public.bookings ENABLE TRIGGER USER;
    `);
    expect((await move("provider", id, "on_the_way")).error).toMatch(/BOOKING_ONLINE_NO_TRAVEL_STEPS/);
  });

  it.each([
    ["customer", "price_total = price_total + 1"],
    ["customer", "price_subtotal = 1"],
    ["customer", "price_discount = price_discount + 1"],
    ["provider", "price_provider_net = 1"],
    ["provider", "price_commission_amount = 0"],
    ["provider", "price_commission_percent = 0"],
    ["provider", "price_travel_fee = price_travel_fee + 1"],
    ["customer", "provider_id = '" + IDS.otherProvider + "'"],
    ["customer", "promo_code = 'FREE'"],
  ] as Array<[Who, string]>)("rule: frozen field (%s sets %s)", async (who, set) => {
    const id = await at("pending");
    const r = await tryAsUser(db, USER[who], `UPDATE public.bookings SET ${set} WHERE id = $1 RETURNING id`, [id]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/cannot be changed after creation|permission denied|violates/);
  });

  it("rule: schedule change outside reschedule is refused", async () => {
    const id = await at("confirmed");
    const r = await tryAsUser(
      db,
      IDS.providerUser,
      "UPDATE public.bookings SET start_at = start_at + interval '1 hour', end_at = end_at + interval '1 hour' WHERE id = $1 RETURNING id",
      [id],
    );
    expect(r.error).toMatch(/accepted reschedule request/);
  });

  it("rule: session timestamps cannot be written directly", async () => {
    const id = await at("in_progress");
    const read = () =>
      queryRows<{ s: string | null }>(db, "SELECT session_started_at::text AS s FROM public.bookings WHERE id = $1", [id]);
    const before = (await read())[0]?.s;
    const r = await tryAsUser(
      db,
      IDS.providerUser,
      "UPDATE public.bookings SET session_started_at = now() - interval '5 hours' WHERE id = $1 RETURNING id",
      [id],
    );
    // Refused by the transition trigger, or silently reset by the client-column guard: never written.
    if (!r.ok) expect(r.error).toMatch(/Session timestamps cannot be changed directly|permission denied/);
    expect((await read())[0]?.s).toBe(before);
  });

  it("rule: auto-complete keeps the price snapshot", async () => {
    const id = await at("completion_requested");
    const before = await queryRows<{ total: string; net: string | null }>(
      db,
      "SELECT price_total::text AS total, price_provider_net::text AS net FROM public.bookings WHERE id = $1",
      [id],
    );
    const r = await tryAsService(
      db,
      `UPDATE public.bookings SET status = 'completed', price_total = 1, price_provider_net = 1
       WHERE id = $1 AND set_config('app.auto_complete_in_progress', 'on', true) = 'on' RETURNING id`,
      [id],
    );
    expect(r.error).toBeUndefined();
    const after = await queryRows<{ total: string; net: string | null; status: string }>(
      db,
      "SELECT price_total::text AS total, price_provider_net::text AS net, status::text AS status FROM public.bookings WHERE id = $1",
      [id],
    );
    expect(after[0]?.status).toBe("completed");
    expect(after[0]?.total).toBe(before[0]?.total);
    expect(after[0]?.net).toBe(before[0]?.net);
  });

  it("rule: commission regular percent is locked", async () => {
    const id = await at("pending");
    const before = await queryRows<{ p: string | null }>(
      db,
      "SELECT price_commission_regular_percent::text AS p FROM public.bookings WHERE id = $1",
      [id],
    );
    const r = await tryAsService(
      db,
      "UPDATE public.bookings SET price_commission_regular_percent = 99 WHERE id = $1 RETURNING id",
      [id],
    );
    expect(r.error).toBeUndefined();
    const after = await queryRows<{ p: string | null }>(
      db,
      "SELECT price_commission_regular_percent::text AS p FROM public.bookings WHERE id = $1",
      [id],
    );
    expect(after[0]?.p).toBe(before[0]?.p);
  });
});
