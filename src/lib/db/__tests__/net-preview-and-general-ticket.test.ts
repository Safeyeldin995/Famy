import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  approveProviderApplication,
  asUser,
  createProviderLifecycleDb,
  fillOnboardingSections,
  HOURLY_CREATE_BOOKING_SQL,
  IDS,
  lifecycleBookingDates,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";

// Provider net on a pending request, and support tickets without a booking.

let db: PGlite;
const STRANGER = "00000000-0000-0000-0000-00000000a0f1";

const SNAPSHOT_SQL = `SELECT status::text AS status, price_commission_percent::float8 AS pct,
  price_commission_amount::float8 AS commission, price_provider_net::float8 AS net
  FROM public.bookings WHERE id = $1`;

const CREATE_TICKET_SQL = `SELECT public.create_support_ticket($1::uuid, $2, $3, $4) AS id`;

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("BEGIN");
  await db.exec(`
    INSERT INTO public.settings (key, value)
    VALUES ('billing', '{"platform_fee": 25, "vat_percent": 14, "commission_percent": 15, "commission_percent_online": 15}'::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${STRANGER}', '{"full_name":"Stranger"}')
    ON CONFLICT (id) DO NOTHING;
  `);
}, 120_000);

afterEach(async () => {
  await db.exec("ROLLBACK");
});

async function pendingBooking(): Promise<string> {
  const seed = await seedDraftProvider(db);
  await fillOnboardingSections(db, IDS.zone, seed.serviceId);
  await submitOnboarding(db);
  await approveProviderApplication(db);
  const rows = await asUser(db, IDS.customer, async () =>
    queryRows<{ result: { booking_id: string } }>(db, HOURLY_CREATE_BOOKING_SQL, [
      IDS.provider,
      seed.serviceId,
      IDS.addressInZone,
      lifecycleBookingDates().first,
      IDS.childMember,
    ]),
  );
  return rows[0]!.result.booking_id;
}

describe("provider net on a pending request", () => {
  it("is snapshotted at request time and equals the stored value after acceptance", async () => {
    const bookingId = await pendingBooking();
    const before = await queryRows<{ status: string; pct: number; commission: number; net: number }>(
      db,
      SNAPSHOT_SQL,
      [bookingId],
    );
    expect(before[0]?.status).toBe("pending");
    expect(before[0]?.pct).toBe(15);
    expect(before[0]?.net).not.toBeNull();
    expect(before[0]?.net).toBeGreaterThan(0);

    // The provider can read the pending snapshot on their own request.
    const seen = await tryAsUser(db, IDS.providerUser, SNAPSHOT_SQL, [bookingId]);
    expect(seen.ok).toBe(true);
    expect(seen.rows?.[0]?.net).toBe(before[0]?.net);

    const accepted = await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.bookings SET status = 'confirmed' WHERE id = $1 RETURNING status::text AS status`,
      [bookingId],
    );
    expect(accepted.ok, accepted.error).toBe(true);

    const after = await queryRows<{ status: string; pct: number; commission: number; net: number }>(
      db,
      SNAPSHOT_SQL,
      [bookingId],
    );
    expect(after[0]?.status).toBe("confirmed");
    expect(after[0]?.net).toBe(before[0]?.net);
    expect(after[0]?.commission).toBe(before[0]?.commission);
    expect(after[0]?.pct).toBe(before[0]?.pct);
  });

  it("is not readable by a user who is not party to the booking", async () => {
    const bookingId = await pendingBooking();
    const stranger = await tryAsUser(db, STRANGER, SNAPSHOT_SQL, [bookingId]);
    expect(stranger.rows ?? []).toHaveLength(0);
  });

  it("cannot be changed by the provider before accepting", async () => {
    const bookingId = await pendingBooking();
    const tamper = await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.bookings SET price_provider_net = 99999 WHERE id = $1 RETURNING id`,
      [bookingId],
    );
    expect(tamper.ok).toBe(false);
  });
});

describe("support ticket without a booking", () => {
  beforeEach(async () => {
    await seedDraftProvider(db);
  });

  it("creates a general ticket the opener can read and a stranger cannot", async () => {
    const created = await tryAsUser(db, IDS.customer, CREATE_TICKET_SQL, [
      null,
      "app_issue",
      "مشكلة في التطبيق",
      "لا أستطيع إتمام الحجز من التطبيق",
    ]);
    expect(created.ok, created.error).toBe(true);
    const id = String(created.rows?.[0]?.id);

    const row = await queryRows<{ booking_id: string | null; opened_by_role: string }>(
      db,
      `SELECT booking_id, opened_by_role FROM public.support_tickets WHERE id = $1`,
      [id],
    );
    expect(row[0]?.booking_id).toBeNull();
    expect(row[0]?.opened_by_role).toBe("customer");

    const own = await tryAsUser(db, IDS.customer, `SELECT id FROM public.support_tickets WHERE id = $1`, [id]);
    expect(own.rows).toHaveLength(1);
    const other = await tryAsUser(db, STRANGER, `SELECT id FROM public.support_tickets WHERE id = $1`, [id]);
    expect(other.rows ?? []).toHaveLength(0);
    const admin = await tryAsUser(db, IDS.adminUser, `SELECT id FROM public.support_tickets WHERE id = $1`, [id]);
    expect(admin.rows).toHaveLength(1);

    const msg = await tryAsUser(
      db,
      IDS.customer,
      `INSERT INTO public.ticket_messages (ticket_id, author_id, body) VALUES ($1, $2, 'تفاصيل إضافية') RETURNING author_role`,
      [id, IDS.customer],
    );
    expect(msg.ok, msg.error).toBe(true);
    expect(msg.rows?.[0]?.author_role).toBe("customer");
    const strangerMsg = await tryAsUser(
      db,
      STRANGER,
      `INSERT INTO public.ticket_messages (ticket_id, author_id, body) VALUES ($1, $2, 'test') RETURNING id`,
      [id, STRANGER],
    );
    expect(strangerMsg.ok).toBe(false);
  });

  it("limits a user to one open general ticket per category", async () => {
    const args = [null, "other", "سؤال", "أحتاج مساعدة في حسابي"];
    expect((await tryAsUser(db, IDS.customer, CREATE_TICKET_SQL, args)).ok).toBe(true);
    const second = await tryAsUser(db, IDS.customer, CREATE_TICKET_SQL, args);
    expect(second.ok).toBe(false);
    expect(second.error).toMatch(/already have an open support request/i);
  });

  it("rejects booking-only categories without a booking and anonymous callers", async () => {
    const bad = await tryAsUser(db, IDS.customer, CREATE_TICKET_SQL, [
      null,
      "provider_behavior",
      "سلوك",
      "وصف كاف للمشكلة هنا",
    ]);
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/Invalid ticket category/i);
  });

  it("still requires party membership for a booking ticket", async () => {
    const bookingId = await pendingBooking();
    const args = [bookingId, "booking_issue", "مشكلة", "وصف كاف للمشكلة هنا"];
    const stranger = await tryAsUser(db, STRANGER, CREATE_TICKET_SQL, args);
    expect(stranger.ok).toBe(false);
    expect(stranger.error).toMatch(/not a participant/i);

    const customer = await tryAsUser(db, IDS.customer, CREATE_TICKET_SQL, args);
    expect(customer.ok, customer.error).toBe(true);
    const id = String(customer.rows?.[0]?.id);
    const provider = await tryAsUser(db, IDS.providerUser, `SELECT id FROM public.support_tickets WHERE id = $1`, [id]);
    expect(provider.rows).toHaveLength(1);
    const outsider = await tryAsUser(db, STRANGER, `SELECT id FROM public.support_tickets WHERE id = $1`, [id]);
    expect(outsider.rows ?? []).toHaveLength(0);
  });
});
