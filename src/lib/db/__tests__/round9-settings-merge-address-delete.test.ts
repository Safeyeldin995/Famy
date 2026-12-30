import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { cairoDatePlusDays } from "./cairo-stable-booking-date";
import {
  allowCompletionForBooking,
  asServiceRole,
  asUser,
  bookingStatus,
  completeHappyPath,
  createBookingLifecycleDb,
  expectRejected,
  IDS,
  LIFECYCLE_SLOT_END,
  LIFECYCLE_SLOT_START,
  lifecycleBookingBaseDate,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
  updateBookingStatus,
} from "./booking-lifecycle.harness";

// Round 9:
// 1) Saving the admin booking-expiry form (3 keys) must not drop
//    completion_auto_from or the confirmed-unpaid deadlines.
// 2) A saved address used by a booking can be deleted; the booking keeps its
//    location snapshot, and address_id stays locked for every other change.

let db: PGlite;

const CUTOFF = "2020-01-01T00:00:00Z";

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  // Creates the marketplace fixture and grants the admin role.
  await seedLifecycleBooking(db);
}, 120_000);

afterAll(async () => {
  await db?.close();
});

async function readBookingExpiry(): Promise<Record<string, unknown>> {
  const rows = await queryRows<{ value: Record<string, unknown> }>(
    db,
    `SELECT value FROM public.settings WHERE key = 'booking_expiry'`,
  );
  return rows[0]?.value ?? {};
}

async function setStoredBookingExpiry(value: Record<string, unknown>): Promise<void> {
  await asServiceRole(db, () =>
    db.query(`UPDATE public.settings SET value = $1::jsonb WHERE key = 'booking_expiry'`, [
      JSON.stringify(value),
    ]),
  );
}

/** Same statement PostgREST runs for .upsert({ key, value }, { onConflict: "key" }). */
async function adminUpsertBookingExpiry(value: Record<string, unknown>) {
  return tryAsUser(
    db,
    IDS.adminUser,
    `INSERT INTO public.settings (key, value) VALUES ('booking_expiry', $1::jsonb)
     ON CONFLICT (key) DO UPDATE SET key = EXCLUDED.key, value = EXCLUDED.value
     RETURNING value`,
    [JSON.stringify(value)],
  );
}

const FORM = { pending_ttl_hours: 10, min_hours_before_start: 3, auto_complete_hours: 4 };

describe("settings.booking_expiry: admin save keeps keys it does not send", () => {
  it("keeps completion_auto_from and the unpaid deadlines after a 3-key save", async () => {
    await setStoredBookingExpiry({
      pending_ttl_hours: 12,
      min_hours_before_start: 2,
      auto_complete_hours: 6,
      completion_auto_from: CUTOFF,
      confirmed_unpaid_hours_after_confirm: 5,
      confirmed_unpaid_minutes_before_start: 90,
    });

    const result = await adminUpsertBookingExpiry(FORM);
    expect(result.ok, result.error).toBe(true);

    const stored = await readBookingExpiry();
    expect(stored).toMatchObject({
      ...FORM,
      completion_auto_from: CUTOFF,
      confirmed_unpaid_hours_after_confirm: 5,
      confirmed_unpaid_minutes_before_start: 90,
    });

    const settings = await queryRows<{
      completion_auto_from: string;
      unpaid_hours: string;
      unpaid_minutes: string;
      ttl: string;
    }>(
      db,
      `SELECT (completion_auto_from = $1::timestamptz)::text AS completion_auto_from,
              confirmed_unpaid_hours_after_confirm::text AS unpaid_hours,
              confirmed_unpaid_minutes_before_start::text AS unpaid_minutes,
              pending_ttl_hours::text AS ttl
       FROM public.booking_expiry_settings()`,
      [CUTOFF],
    );
    expect(settings[0]).toEqual({
      completion_auto_from: "true",
      unpaid_hours: "5",
      unpaid_minutes: "90",
      ttl: "10",
    });
  });

  it("never drops completion_auto_from, even when a save sends it as null", async () => {
    await setStoredBookingExpiry({ ...FORM, completion_auto_from: CUTOFF });
    const result = await adminUpsertBookingExpiry({ ...FORM, completion_auto_from: null });
    expect(result.ok, result.error).toBe(true);
    expect((await readBookingExpiry()).completion_auto_from).toBe(CUTOFF);
  });

  it("still lets a valid new completion_auto_from replace the old one", async () => {
    await setStoredBookingExpiry({ ...FORM, completion_auto_from: CUTOFF });
    await asServiceRole(db, () =>
      db.exec(`
        UPDATE public.settings
        SET value = value || '{"completion_auto_from":"2021-06-01T00:00:00Z"}'::jsonb
        WHERE key = 'booking_expiry';
      `),
    );
    expect((await readBookingExpiry()).completion_auto_from).toBe("2021-06-01T00:00:00Z");
  });

  it("keeps the existing validation (TTL below 1 is refused)", async () => {
    const result = await adminUpsertBookingExpiry({ ...FORM, pending_ttl_hours: 0 });
    expectRejected(result, /pending_ttl_hours must be at least 1/, "ttl 0");
  });

  it("auto_complete_bookings still completes bookings after an admin save", async () => {
    await setStoredBookingExpiry({
      pending_ttl_hours: 12,
      min_hours_before_start: 2,
      auto_complete_hours: 6,
      completion_auto_from: CUTOFF,
    });
    const save = await adminUpsertBookingExpiry({
      pending_ttl_hours: 12,
      min_hours_before_start: 2,
      auto_complete_hours: 6,
    });
    expect(save.ok, save.error).toBe(true);

    const { bookingId } = await seedLifecycleBooking(db);
    for (const step of [
      { user: IDS.providerUser, status: "confirmed" },
      { user: IDS.providerUser, status: "on_the_way" },
      { user: IDS.providerUser, status: "arrived" },
      { user: IDS.customer, status: "in_progress" },
    ] as const) {
      const r = await updateBookingStatus(db, step.user, bookingId, step.status);
      expect(r.ok, r.error).toBe(true);
    }
    await allowCompletionForBooking(db, bookingId);
    const req = await updateBookingStatus(db, IDS.providerUser, bookingId, "completion_requested");
    expect(req.ok, req.error).toBe(true);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET completion_requested_at = now() - interval '7 hours' WHERE id = $1`,
        [bookingId],
      ),
    );

    const n = await asServiceRole(db, () =>
      queryRows<{ n: number }>(db, `SELECT public.auto_complete_bookings()::int AS n`),
    );
    expect(n[0]?.n).toBe(1);
    expect(await bookingStatus(db, bookingId)).toBe("completed");
  });
});

async function insertCustomerAddress(street: string): Promise<string> {
  const rows = await asUser(db, IDS.customer, () =>
    queryRows<{ id: string }>(
      db,
      `INSERT INTO public.addresses (user_id, label, line1, street, city, area, lat, lng, is_default)
       VALUES ($1, 'home', $2, $2, 'Cairo', 'Lifecycle Zone', 30.05, 31.25, false)
       RETURNING id`,
      [IDS.customer, street],
    ),
  );
  return rows[0]!.id;
}

async function createBookingAt(addressId: string): Promise<string> {
  const serviceRows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = 'hourly-babysitting' LIMIT 1`,
  );
  const countRows = await queryRows<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM public.bookings WHERE provider_id = $1`,
    [IDS.provider],
  );
  const slotDate = cairoDatePlusDays(lifecycleBookingBaseDate(), countRows[0]?.n ?? 0);
  const created = await asUser(db, IDS.customer, () =>
    queryRows<{ result: { booking_id: string } }>(
      db,
      `SELECT public.create_booking(
         $1::uuid, $2::uuid, $3::uuid,
         ($5::date + $6::time) AT TIME ZONE 'Africa/Cairo',
         ($5::date + $7::time) AT TIME ZONE 'Africa/Cairo',
         gen_random_uuid(), $4::uuid,
         NULL, NULL, '[]'::jsonb, NULL, NULL, NULL, NULL,
         'adult_present'
       ) AS result`,
      [
        IDS.provider,
        serviceRows[0]!.id,
        addressId,
        IDS.childMember,
        slotDate,
        LIFECYCLE_SLOT_START,
        LIFECYCLE_SLOT_END,
      ],
    ),
  );
  const bookingId = created[0]!.result.booking_id;
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.bookings
       SET start_at = now() - interval '45 minutes', end_at = now() + interval '75 minutes'
       WHERE id = $1`,
      [bookingId],
    ),
  );
  return bookingId;
}

describe("deleting a saved address that a booking used", () => {
  it("lets the customer delete it; the completed booking keeps its location snapshot", async () => {
    const addressId = await insertCustomerAddress("Old street 1");
    const bookingId = await createBookingAt(addressId);
    await completeHappyPath(db, bookingId);
    expect(await bookingStatus(db, bookingId)).toBe("completed");

    const del = await tryAsUser(
      db,
      IDS.customer,
      `DELETE FROM public.addresses WHERE id = $1 RETURNING id`,
      [addressId],
    );
    expect(del.ok, del.error).toBe(true);
    expect(del.rows).toHaveLength(1);

    const booking = await queryRows<{ address_id: string | null; status: string }>(
      db,
      `SELECT address_id, status::text AS status FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(booking[0]).toEqual({ address_id: null, status: "completed" });

    // The customer still sees where the booking took place.
    const location = await asUser(db, IDS.customer, () =>
      queryRows<{
        address_id: string | null;
        street: string;
        city: string;
        area: string;
        lat: number;
      }>(
        db,
        `SELECT address_id, street, city, area, lat FROM public.booking_locations WHERE booking_id = $1`,
        [bookingId],
      ),
    );
    expect(location[0]).toEqual({
      address_id: null,
      street: "Old street 1",
      city: "Cairo",
      area: "Lifecycle Zone",
      lat: 30.05,
    });
  });

  it("refuses deleting an address while a booking on it is still open", async () => {
    const addressId = await insertCustomerAddress("Live street 2");
    const bookingId = await createBookingAt(addressId);
    for (const status of ["pending", "confirmed", "no_show", "disputed"] as const) {
      await asServiceRole(db, () =>
        db.query(`UPDATE public.bookings SET status = $1::public.booking_status WHERE id = $2`, [
          status,
          bookingId,
        ]),
      );
      const del = await tryAsUser(db, IDS.customer, `DELETE FROM public.addresses WHERE id = $1`, [
        addressId,
      ]);
      expectRejected(del, /ADDRESS_IN_USE_BY_OPEN_BOOKING/, `delete with ${status} booking`);
    }
    const still = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.addresses WHERE id = $1`,
      [addressId],
    );
    expect(still[0]?.n).toBe(1);

    // Once the booking is terminal (cancelled), the delete goes through.
    await asServiceRole(db, () =>
      db.query(`UPDATE public.bookings SET status = 'cancelled' WHERE id = $1`, [bookingId]),
    );
    const del = await tryAsUser(db, IDS.customer, `DELETE FROM public.addresses WHERE id = $1`, [
      addressId,
    ]);
    expect(del.ok, del.error).toBe(true);
    const loc = await queryRows<{ street: string }>(
      db,
      `SELECT street FROM public.booking_locations WHERE booking_id = $1`,
      [bookingId],
    );
    expect(loc[0]?.street).toBe("Live street 2");
  });
});

describe("deleting an address when the provider is no longer bookable", () => {
  it("works for a completed booking whose provider is now on vacation; snapshot kept", async () => {
    const addressId = await insertCustomerAddress("Vacation street");
    const bookingId = await createBookingAt(addressId);
    await completeHappyPath(db, bookingId);
    await db.query(`UPDATE public.providers SET vacation_mode = true WHERE id = $1`, [
      IDS.provider,
    ]);
    try {
      const del = await tryAsUser(db, IDS.customer, `DELETE FROM public.addresses WHERE id = $1`, [
        addressId,
      ]);
      expect(del.ok, del.error).toBe(true);
    } finally {
      await db.query(`UPDATE public.providers SET vacation_mode = false WHERE id = $1`, [
        IDS.provider,
      ]);
    }
    const booking = await queryRows<{ address_id: string | null; status: string }>(
      db,
      `SELECT address_id, status::text AS status FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(booking[0]).toEqual({ address_id: null, status: "completed" });
    const loc = await queryRows<{ street: string }>(
      db,
      `SELECT street FROM public.booking_locations WHERE booking_id = $1`,
      [bookingId],
    );
    expect(loc[0]?.street).toBe("Vacation street");
  });
});

describe("family members cannot be hard-deleted by customers", () => {
  it("refuses the delete with the Production DELETE grant mirrored, and the revoke removes it", async () => {
    // Production drifted: authenticated held DELETE on family_members.
    await db.exec(`GRANT DELETE ON public.family_members TO anon, authenticated;`);
    const live = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.bookings
       WHERE family_member_id = $1 AND status NOT IN ('completed', 'cancelled')`,
      [IDS.childMember],
    );
    expect(live[0]?.n).toBeGreaterThan(0);

    // Even with the grant, the booking guards refuse clearing a live booking's child.
    const withGrant = await tryAsUser(
      db,
      IDS.customer,
      `DELETE FROM public.family_members WHERE id = $1`,
      [IDS.childMember],
    );
    expectRejected(
      withGrant,
      /Babysitting requires an owned child|cannot be changed after creation/,
      "child delete with grant",
    );

    // The migration's revoke brings Production back to the repository grants.
    await db.exec(`REVOKE DELETE ON public.family_members FROM anon, authenticated;`);
    const afterRevoke = await tryAsUser(
      db,
      IDS.customer,
      `DELETE FROM public.family_members WHERE id = $1`,
      [IDS.childMember],
    );
    expectRejected(afterRevoke, /permission denied for table family_members/, "child delete");

    const privileges = await queryRows<{ authenticated: boolean; anon: boolean }>(
      db,
      `SELECT has_table_privilege('authenticated', 'public.family_members', 'DELETE') AS authenticated,
              has_table_privilege('anon', 'public.family_members', 'DELETE') AS anon`,
    );
    expect(privileges[0]).toEqual({ authenticated: false, anon: false });
    const still = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.family_members WHERE id = $1`,
      [IDS.childMember],
    );
    expect(still[0]?.n).toBe(1);
  });

  it("the migration revokes DELETE on family_members from anon and authenticated", () => {
    const sql = readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/20261212220000_round9_settings_merge_address_delete.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("REVOKE DELETE ON public.family_members FROM anon, authenticated;");
  });
});

describe("address_id stays locked on bookings", () => {
  it("a customer cannot move a live booking to another address", async () => {
    const first = await insertCustomerAddress("First street");
    const other = await insertCustomerAddress("Other street");
    const bookingId = await createBookingAt(first);
    const result = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.bookings SET address_id = $1 WHERE id = $2 RETURNING id`,
      [other, bookingId],
    );
    expectRejected(result, /cannot be changed after creation/, "address change");
    const rows = await queryRows<{ address_id: string }>(
      db,
      `SELECT address_id FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(rows[0]?.address_id).toBe(first);
  });

  it("a customer cannot clear address_id while the address still exists", async () => {
    const addressId = await insertCustomerAddress("Still here street");
    const bookingId = await createBookingAt(addressId);
    const result = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.bookings SET address_id = NULL WHERE id = $1 RETURNING id`,
      [bookingId],
    );
    expectRejected(result, /cannot be changed after creation/, "address clear");
  });

  it("the location snapshot stays immutable for direct edits", async () => {
    const addressId = await insertCustomerAddress("Snapshot street");
    const bookingId = await createBookingAt(addressId);
    // Service role has UPDATE on the table; the trigger still refuses a direct
    // edit while the address exists.
    let error = "";
    try {
      await asServiceRole(db, () =>
        db.query(`UPDATE public.booking_locations SET address_id = NULL WHERE booking_id = $1`, [
          bookingId,
        ]),
      );
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    expect(error).toMatch(/booking_locations rows are immutable/);
  });
});

// Runs last: it moves every booking of the shared customer out of the
// account-deletion "active" set and anonymizes the account.
describe("account anonymization still deletes addresses", () => {
  it("anonymize_account deletes an address whose booking is no_show (open for the guard)", async () => {
    const addressId = await insertCustomerAddress("Anonymize street");
    const bookingId = await createBookingAt(addressId);
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET status = 'completed'
         WHERE customer_id = $1 AND status NOT IN ('completed', 'cancelled', 'no_show')`,
        [IDS.customer],
      ),
    );
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.bookings SET status = 'no_show', no_show_party = 'provider' WHERE id = $1`,
        [bookingId],
      ),
    );

    // Same caller as the delete-account edge function: service role.
    await asServiceRole(db, () =>
      db.query(`SELECT public.anonymize_account($1::uuid, true)`, [IDS.customer]),
    );

    const left = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.addresses WHERE user_id = $1`,
      [IDS.customer],
    );
    expect(left[0]?.n).toBe(0);
    const booking = await queryRows<{ address_id: string | null; status: string }>(
      db,
      `SELECT address_id, status::text AS status FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(booking[0]).toEqual({ address_id: null, status: "no_show" });
    const loc = await queryRows<{ city: string; street: string | null }>(
      db,
      `SELECT city, street FROM public.booking_locations WHERE booking_id = $1`,
      [bookingId],
    );
    expect(loc[0]).toEqual({ city: "Cairo", street: null });
  });
});
