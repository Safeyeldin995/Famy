/**
 * Contract: booking_scheduling_settings (the reschedule picker's provider settings, issue #934).
 *
 * Latest definition:
 *   booking_scheduling_settings .. 20261218020000_booking_scheduling_settings.sql:13
 *
 * Rule inventory (rule -> test):
 *  booking_scheduling_settings
 *   S1 the booking's customer reads the settings check_booking_slot uses
 *                                                   "rule: the booking's customer reads the provider's scheduling settings"
 *   S2 the booking's provider reads them ........... "rule: the booking's provider reads them"
 *   S3 a stranger cannot read it ................... "rule: a stranger cannot read it"
 *   S4 another provider cannot read it ............. "rule: another provider cannot read it"
 *   S5 a missing booking gets the same refusal ..... "rule: a missing booking gets the same refusal"
 *   S6 guests cannot call it ....................... "rule: anon cannot call booking_scheduling_settings"
 *   S7 SECURITY DEFINER with a fixed search_path ... "rule: security definer with search_path set"
 *   S8 still answers once the provider is no longer marketplace-eligible
 *                                                   "rule: settings stay readable when the marketplace lookup has no row"
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  IDS,
  asUser,
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
  tryAsAnon,
  tryAsUser,
} from "../booking-lifecycle.harness";

const STRANGER = "00000000-0000-0000-0000-000000000002";
const MISSING_BOOKING = "00000000-0000-0000-0000-00000000dead";
const READ = `SELECT is_active, vacation_mode, min_notice_hours, max_advance_days, buffer_minutes
  FROM public.booking_scheduling_settings($1::uuid)`;

describe("booking_scheduling_settings contract", () => {
  let db: PGlite;
  let bookingId: string;
  let serviceId: string;

  beforeAll(async () => {
    db = await createBookingLifecycleDb();
    await db.exec(`
      INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${STRANGER}', '{"full_name":"Stranger"}')
      ON CONFLICT (id) DO NOTHING;
    `);
    ({ bookingId, serviceId } = await seedLifecycleBooking(db, { status: "confirmed" }));
    // Distinct values, so the test proves they come from the booking's provider row.
    await db.exec(`
      UPDATE public.providers
      SET min_notice_hours = 1, max_advance_days = 45, buffer_minutes = 10
      WHERE id = '${IDS.provider}';
    `);
  }, 120_000);

  afterAll(async () => {
    await db.close();
  });

  const expected = {
    is_active: true,
    vacation_mode: false,
    min_notice_hours: 1,
    max_advance_days: 45,
    buffer_minutes: 10,
  };

  it("rule: the booking's customer reads the provider's scheduling settings", async () => {
    const rows = await asUser(db, IDS.customer, () => queryRows(db, READ, [bookingId]));
    expect(rows).toEqual([expected]);
  });

  it("rule: the booking's provider reads them", async () => {
    const rows = await asUser(db, IDS.providerUser, () => queryRows(db, READ, [bookingId]));
    expect(rows).toEqual([expected]);
  });

  it("rule: a stranger cannot read it", async () => {
    const result = await tryAsUser(db, STRANGER, READ, [bookingId]);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Booking not found.");
  });

  it("rule: another provider cannot read it", async () => {
    const result = await tryAsUser(db, IDS.otherProviderUser, READ, [bookingId]);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Booking not found.");
  });

  it("rule: a missing booking gets the same refusal", async () => {
    const result = await tryAsUser(db, IDS.customer, READ, [MISSING_BOOKING]);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Booking not found.");
  });

  it("rule: anon cannot call booking_scheduling_settings", async () => {
    const rows = await queryRows<{ anon: boolean; authenticated: boolean; public_role: boolean }>(
      db,
      `SELECT
         has_function_privilege('anon', 'public.booking_scheduling_settings(uuid)', 'EXECUTE') AS anon,
         has_function_privilege('authenticated', 'public.booking_scheduling_settings(uuid)', 'EXECUTE') AS authenticated,
         EXISTS (
           SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
           WHERE p.oid = 'public.booking_scheduling_settings(uuid)'::regprocedure
             AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
         ) AS public_role`,
    );
    expect(rows[0]).toEqual({ anon: false, authenticated: true, public_role: false });
    const result = await tryAsAnon(db, READ, [bookingId]);
    expect(result.ok).toBe(false);
  });

  it("rule: security definer with search_path set", async () => {
    const rows = await queryRows<{ secdef: boolean; config: string[] | null }>(
      db,
      `SELECT prosecdef AS secdef, proconfig AS config FROM pg_proc
       WHERE oid = 'public.booking_scheduling_settings(uuid)'::regprocedure`,
    );
    expect(rows[0]!.secdef).toBe(true);
    expect(rows[0]!.config).toContain("search_path=public");
  });

  it("rule: settings stay readable when the marketplace lookup has no row", async () => {
    const marketplace = `SELECT min_notice_hours FROM public.marketplace_provider_booking_settings(
      $1::uuid, $2::uuid, $3::uuid, 'in_person')`;
    const before = await asUser(db, IDS.customer, () =>
      queryRows(db, marketplace, [IDS.provider, serviceId, IDS.address]),
    );
    expect(before).toHaveLength(1);
    // Test-only: the provider's service is no longer approved, so the marketplace
    // checks fail for this provider (as after an admin change of price bounds).
    await db.exec(`
      ALTER TABLE public.provider_services DISABLE TRIGGER USER;
      UPDATE public.provider_services SET status = 'pending'
      WHERE provider_id = '${IDS.provider}' AND service_id = '${serviceId}';
      ALTER TABLE public.provider_services ENABLE TRIGGER USER;
    `);
    const after = await asUser(db, IDS.customer, () =>
      queryRows(db, marketplace, [IDS.provider, serviceId, IDS.address]),
    );
    expect(after).toHaveLength(0);
    const rows = await asUser(db, IDS.customer, () => queryRows(db, READ, [bookingId]));
    expect(rows).toEqual([expected]);
  });
});
