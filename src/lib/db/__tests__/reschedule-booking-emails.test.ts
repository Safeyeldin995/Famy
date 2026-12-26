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

const MIGRATION = "20261228130100_reschedule_booking_emails.sql";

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

async function requestRescheduleCustomer(bookingId: string) {
  const day = cairoDatePlusDays(lifecycleBookingBaseDate(), 90);
  return asUser(db, IDS.customer, () =>
    queryRows<{ id: string }>(
      db,
      `SELECT public.request_reschedule($1::uuid, ($2::date + time '${LIFECYCLE_RESCHEDULE_START}') AT TIME ZONE 'Africa/Cairo',
         ($2::date + time '${LIFECYCLE_RESCHEDULE_END}') AT TIME ZONE 'Africa/Cairo', 'please move') AS id`,
      [bookingId, day],
    ),
  );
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
    ["reschedule_requested", IDS.customer, IDS.providerUser],
    ["reschedule_accepted", IDS.providerUser, IDS.customer],
    ["reschedule_rejected", IDS.customer, IDS.providerUser],
    ["reschedule_cancelled", IDS.providerUser, IDS.customer],
  ] as const)("%s queues one email for the notified party", async (type, requester, otherParty) => {
    const bookingId = await seedConfirmedBooking();
    const requestId = await insertRescheduleRequest(bookingId, requester);

    if (type === "reschedule_requested") {
      // Already created by INSERT trigger.
    } else if (type === "reschedule_accepted") {
      await asUser(db, otherParty, () =>
        db.query(`SELECT public.respond_reschedule($1::uuid, 'accept')`, [requestId]),
      );
    } else if (type === "reschedule_rejected") {
      await asUser(db, otherParty, () =>
        db.query(`SELECT public.respond_reschedule($1::uuid, 'reject', 'no')`, [requestId]),
      );
    } else {
      await asUser(db, requester, () =>
        db.query(`SELECT public.cancel_reschedule_request($1::uuid)`, [requestId]),
      );
    }

    const recipient =
      type === "reschedule_requested"
        ? otherParty
        : type === "reschedule_cancelled"
          ? otherParty
          : requester;
    expect(await noteCount(bookingId, type, recipient)).toBe(1);
    expect((await emailForUser(bookingId, type, recipient))?.status).toBe("queued");
  });

  it("respects booking_email opt-out", async () => {
    const bookingId = await seedConfirmedBooking();
    await setPrefs(IDS.providerUser, false);
    await insertRescheduleRequest(bookingId, IDS.customer);
    expect((await emailForUser(bookingId, "reschedule_requested", IDS.providerUser))?.status).toBe(
      "opted_out",
    );
    await db.query(`DELETE FROM public.notification_preferences WHERE user_id = $1`, [
      IDS.providerUser,
    ]);
  });

  it("admin accept and reject notify and email both parties once each", async () => {
    await db.query(`DELETE FROM public.notification_preferences WHERE user_id IN ($1, $2, $3)`, [
      IDS.customer,
      IDS.providerUser,
      IDS.otherProviderUser,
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

    const { bookingId: bookingId2 } = await seedLifecycleBooking(db, {
      status: "confirmed",
      providerId: IDS.otherProvider,
    });
    await setEmail(IDS.otherProviderUser, "other-tutor@example.com");
    const requestId2 = await insertRescheduleRequest(bookingId2, IDS.otherProviderUser, 55);
    await asUser(db, IDS.adminUser, () =>
      db.query(`SELECT public.admin_resolve_reschedule($1::uuid, 'reject', 'admin no')`, [
        requestId2,
      ]),
    );
    expect(await noteCount(bookingId2, "reschedule_rejected")).toBe(2);
    for (const user of [IDS.customer, IDS.otherProviderUser]) {
      expect((await emailForUser(bookingId2, "reschedule_rejected", user))?.status).toBe("queued");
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

  it("customer or provider response still notifies only the requester", async () => {
    const bookingId = await seedConfirmedBooking();
    const [req] = await requestRescheduleCustomer(bookingId);
    expect(await noteCount(bookingId, "reschedule_requested")).toBe(1);
    await asUser(db, IDS.providerUser, () =>
      db.query(`SELECT public.respond_reschedule($1::uuid, 'accept')`, [req.id]),
    );
    expect(await noteCount(bookingId, "reschedule_accepted")).toBe(1);
    expect(await noteCount(bookingId, "reschedule_accepted", IDS.customer)).toBe(1);
    expect(await noteCount(bookingId, "reschedule_accepted", IDS.providerUser)).toBe(0);
  });
});
