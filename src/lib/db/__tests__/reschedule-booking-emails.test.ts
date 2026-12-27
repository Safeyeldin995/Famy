import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asUser,
  createBookingLifecycleDb,
  IDS,
  LIFECYCLE_RESCHEDULE_END,
  LIFECYCLE_RESCHEDULE_START,
  lifecycleBookingBaseDate,
  queryRows,
  seedLifecycleBooking,
} from "./booking-lifecycle.harness";
import { cairoDatePlusDays } from "./cairo-stable-booking-date";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

const MIGRATION = "20261228160000_reschedule_emails_accepted_only.sql";

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function rerunMigration() {
  await db.exec(sanitizeMigrationForPglite(readMigrationFile(MIGRATION)));
}

async function setEmail(userId: string, email: string) {
  await db.query(`UPDATE public.profiles SET email = $2 WHERE id = $1`, [userId, email]);
}

async function setPrefs(userId: string, bookingEmail: boolean) {
  await db.query(`DELETE FROM public.notification_preferences WHERE user_id = $1`, [userId]);
  await db.query(
    `INSERT INTO public.notification_preferences (user_id, booking_email) VALUES ($1, $2)`,
    [userId, bookingEmail],
  );
}

async function emailForUser(bookingId: string, type: string, userId: string) {
  const rows = await queryRows<{ status: string; user_id: string }>(
    db,
    `SELECT e.status, n.user_id::text
     FROM public.notifications n
     JOIN public.notification_email_outbox e ON e.notification_id = n.id
     WHERE n.booking_id = $1 AND n.type = $2 AND n.user_id = $3::uuid`,
    [bookingId, type, userId],
  );
  return rows[0];
}

async function noteCount(bookingId: string, type: string, userId?: string) {
  const rows = await queryRows<{ n: string }>(
    db,
    userId
      ? `SELECT count(*)::text AS n FROM public.notifications
           WHERE booking_id = $1 AND type = $2 AND user_id = $3::uuid`
      : `SELECT count(*)::text AS n FROM public.notifications
           WHERE booking_id = $1 AND type = $2`,
    userId ? [bookingId, type, userId] : [bookingId, type],
  );
  return Number(rows[0]!.n);
}

async function seedConfirmedBooking() {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  await setEmail(IDS.customer, "parent@example.com");
  await setEmail(IDS.providerUser, "tutor@example.com");
  return bookingId;
}

async function insertRescheduleRequest(bookingId: string, requestedBy: string, dayOffset = 1) {
  const day = cairoDatePlusDays(lifecycleBookingBaseDate(), dayOffset);
  const rows = await queryRows<{ id: string }>(
    db,
    `INSERT INTO public.booking_reschedule_requests
       (booking_id, original_start_at, original_end_at, proposed_start_at, proposed_end_at, requested_by)
     SELECT id, start_at, end_at,
            ($3::date + time '${LIFECYCLE_RESCHEDULE_START}') AT TIME ZONE 'Africa/Cairo',
            ($3::date + time '${LIFECYCLE_RESCHEDULE_END}') AT TIME ZONE 'Africa/Cairo',
            $2::uuid
     FROM public.bookings WHERE id = $1
     RETURNING id::text`,
    [bookingId, requestedBy, day],
  );
  return rows[0]!.id;
}

describe("reschedule booking emails migration", () => {
  it("is idempotent and keeps famy_email_preference grants", async () => {
    await rerunMigration();
    await rerunMigration();
    const grants = await queryRows<{ acl: string }>(
      db,
      `SELECT proacl::text AS acl FROM pg_proc
       WHERE oid = 'public.famy_email_preference_for_type(text)'::regprocedure`,
    );
    expect(grants[0]?.acl).toContain("authenticated");
    expect(grants[0]?.acl).toContain("service_role");
  });

  it.each([
    ["reschedule_requested", IDS.customer, IDS.providerUser, null, 2] as const,
    ["reschedule_rejected", IDS.customer, IDS.providerUser, "reject", 3] as const,
    ["reschedule_cancelled", IDS.providerUser, IDS.customer, "cancel", 4] as const,
  ])(
    "%s creates in-app notification and queues no email",
    async (type, requester, responderOrRecipient, action, dayOffset) => {
      const bookingId = await seedConfirmedBooking();
      const requestId = await insertRescheduleRequest(bookingId, requester, dayOffset);

      const notifiedUser =
        type === "reschedule_rejected" ? requester : (responderOrRecipient as string);

      if (action === "reject") {
        await asUser(db, responderOrRecipient, () =>
          db.query(`SELECT public.respond_reschedule($1::uuid, 'reject', 'no')`, [requestId]),
        );
      } else if (action === "cancel") {
        await asUser(db, requester, () =>
          db.query(`SELECT public.cancel_reschedule_request($1::uuid)`, [requestId]),
        );
      }

      expect(await noteCount(bookingId, type, notifiedUser)).toBe(1);
      expect(await emailForUser(bookingId, type, notifiedUser)).toBeUndefined();
    },
  );

  it("admin reject notifies both parties and queues no email", async () => {
    const { bookingId } = await seedLifecycleBooking(db, {
      status: "confirmed",
      providerId: IDS.otherProvider,
    });
    await setEmail(IDS.customer, "parent@example.com");
    await setEmail(IDS.otherProviderUser, "other-tutor@example.com");
    const requestId = await insertRescheduleRequest(bookingId, IDS.otherProviderUser, 55);
    await asUser(db, IDS.adminUser, () =>
      db.query(`SELECT public.admin_resolve_reschedule($1::uuid, 'reject', 'admin no')`, [
        requestId,
      ]),
    );
    expect(await noteCount(bookingId, "reschedule_rejected")).toBe(2);
    for (const user of [IDS.customer, IDS.otherProviderUser]) {
      expect(await emailForUser(bookingId, "reschedule_rejected", user)).toBeUndefined();
    }
  });

  it.each([
    ["provider accepts customer request", IDS.customer, IDS.providerUser, 60] as const,
    ["customer accepts provider request", IDS.providerUser, IDS.customer, 95] as const,
  ])("%s queues one email per party", async (_label, requester, responder, dayOffset) => {
    const bookingId = await seedConfirmedBooking();
    const requestId = await insertRescheduleRequest(bookingId, requester, dayOffset);
    await asUser(db, responder, () =>
      db.query(`SELECT public.respond_reschedule($1::uuid, 'accept')`, [requestId]),
    );
    expect(await noteCount(bookingId, "reschedule_accepted")).toBe(2);
    for (const user of [IDS.customer, IDS.providerUser]) {
      expect((await emailForUser(bookingId, "reschedule_accepted", user))?.status).toBe("queued");
    }
  });

  it("admin accept queues one email per party with correct copy and links", async () => {
    await db.query(`DELETE FROM public.notification_preferences WHERE user_id IN ($1, $2, $3)`, [
      IDS.customer,
      IDS.providerUser,
      IDS.adminUser,
    ]);
    const bookingId = await seedConfirmedBooking();
    const requestId = await insertRescheduleRequest(bookingId, IDS.customer, 50);

    await asUser(db, IDS.adminUser, () =>
      db.query(`SELECT public.admin_resolve_reschedule($1::uuid, 'accept', 'admin ok')`, [
        requestId,
      ]),
    );
    expect(await noteCount(bookingId, "reschedule_accepted")).toBe(2);
    for (const user of [IDS.customer, IDS.providerUser]) {
      expect((await emailForUser(bookingId, "reschedule_accepted", user))?.status).toBe("queued");
    }

    const adminAcceptNotes = await queryRows<{
      user_id: string;
      body_ar: string;
      deep_link: string;
    }>(
      db,
      `SELECT user_id::text, body_ar, deep_link FROM public.notifications
       WHERE booking_id = $1 AND type = 'reschedule_accepted' ORDER BY user_id`,
      [bookingId],
    );
    expect(adminAcceptNotes.find((n) => n.user_id === IDS.customer)?.body_ar).toContain(
      "تم تحديث موعد حجزك",
    );
    expect(adminAcceptNotes.find((n) => n.user_id === IDS.providerUser)?.body_ar).toBe(
      "تم تغيير موعد حجزك",
    );
    expect(adminAcceptNotes.find((n) => n.user_id === IDS.customer)?.deep_link).toBe(
      `/booking/${bookingId}`,
    );
    expect(adminAcceptNotes.find((n) => n.user_id === IDS.providerUser)?.deep_link).toBe(
      `/pro/booking/${bookingId}`,
    );
  });

  it("non-admin accept notifies both parties with booking-time-changed copy for the accepter", async () => {
    const bookingId = await seedConfirmedBooking();
    const requestId = await insertRescheduleRequest(bookingId, IDS.customer, 45);
    await asUser(db, IDS.providerUser, () =>
      db.query(`SELECT public.respond_reschedule($1::uuid, 'accept')`, [requestId]),
    );
    const notes = await queryRows<{ user_id: string; body_ar: string; deep_link: string }>(
      db,
      `SELECT user_id::text, body_ar, deep_link FROM public.notifications
       WHERE booking_id = $1 AND type = 'reschedule_accepted'`,
      [bookingId],
    );
    expect(notes.find((n) => n.user_id === IDS.customer)?.body_ar).toContain("تم تحديث موعد حجزك");
    expect(notes.find((n) => n.user_id === IDS.providerUser)?.body_ar).toBe("تم تغيير موعد حجزك");
    expect(notes.find((n) => n.user_id === IDS.customer)?.deep_link).toBe(`/booking/${bookingId}`);
    expect(notes.find((n) => n.user_id === IDS.providerUser)?.deep_link).toBe(
      `/pro/booking/${bookingId}`,
    );
  });

  it("respects booking_email opt-out on accept while still notifying in-app", async () => {
    const bookingId = await seedConfirmedBooking();
    await setPrefs(IDS.providerUser, false);
    const requestId = await insertRescheduleRequest(bookingId, IDS.customer, 48);
    await asUser(db, IDS.providerUser, () =>
      db.query(`SELECT public.respond_reschedule($1::uuid, 'accept')`, [requestId]),
    );
    expect(await noteCount(bookingId, "reschedule_accepted", IDS.customer)).toBe(1);
    expect(await noteCount(bookingId, "reschedule_accepted", IDS.providerUser)).toBe(1);
    expect((await emailForUser(bookingId, "reschedule_accepted", IDS.customer))?.status).toBe(
      "queued",
    );
    expect((await emailForUser(bookingId, "reschedule_accepted", IDS.providerUser))?.status).toBe(
      "opted_out",
    );
    await db.query(`DELETE FROM public.notification_preferences WHERE user_id = $1`, [
      IDS.providerUser,
    ]);
  });
});
