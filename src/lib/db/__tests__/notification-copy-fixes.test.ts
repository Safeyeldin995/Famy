import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
} from "./booking-lifecycle.harness";
import { readMigration } from "./push-notifications.harness";
import { applySql } from "./monitoring-privilege-harness";

const MIGRATION = "20261210160000_notification_copy_fixes.sql";
let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 120_000);

afterAll(async () => {
  await db?.close();
});

type Note = {
  user_id: string;
  type: string;
  category: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  deep_link: string;
  booking_id: string;
};

async function rescheduleNotes(bookingId: string, type: string): Promise<Note[]> {
  return queryRows<Note>(
    db,
    `SELECT user_id::text, type, category, title_en, title_ar, body_en, body_ar, deep_link, booking_id::text
     FROM public.notifications WHERE booking_id = $1 AND type = $2 ORDER BY created_at`,
    [bookingId, type],
  );
}

describe("notification copy fixes migration", () => {
  it("is idempotent", async () => {
    await applySql(db, readMigration(MIGRATION));
    await applySql(db, readMigration(MIGRATION));
  });

  it("reschedule notifications are bilingual, categorised and deep linked", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const [req] = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.booking_reschedule_requests
         (booking_id, original_start_at, original_end_at, proposed_start_at, proposed_end_at, requested_by)
       SELECT id, start_at, end_at, start_at + interval '1 day', end_at + interval '1 day', customer_id
       FROM public.bookings WHERE id = $1 RETURNING id::text`,
      [bookingId],
    );

    const created = await rescheduleNotes(bookingId, "reschedule_requested");
    expect(created).toHaveLength(1);
    expect(created[0].user_id).toBe(IDS.providerUser);
    expect(created[0].category).toBe("booking");
    expect(created[0].deep_link).toBe(`/pro/booking/${bookingId}`);
    expect(created[0].title_ar).toBe("طلب تغيير موعد");
    expect(created[0].body_ar).toBe("طلب الطرف الآخر موعدا جديدا لحجزك");
    expect(created[0].title_en).toBeTruthy();

    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.booking_reschedule_requests
         SET status = 'rejected', response_reason = 'SECRET-REASON' WHERE id = $1`,
        [req.id],
      ),
    );
    const rejected = await rescheduleNotes(bookingId, "reschedule_rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].user_id).toBe(IDS.customer);
    expect(rejected[0].deep_link).toBe(`/booking/${bookingId}`);
    expect(rejected[0].title_ar).toBe("تم رفض الموعد الجديد");
    expect(`${rejected[0].body_en}${rejected[0].body_ar}`).not.toContain("SECRET-REASON");
  });

  it("reminders use Arabic wording and email only the largest lead", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    await asServiceRole(db, () =>
      db.exec(`
        UPDATE public.bookings
        SET start_at = now() + interval '2 days', end_at = now() + interval '2 days 1 hour'
        WHERE id = '${bookingId}';
        UPDATE public.booking_reminders SET scheduled_for = now() - interval '1 minute', status = 'pending'
        WHERE booking_id = '${bookingId}' AND recipient_user_id = '${IDS.customer}';
      `),
    );
    await asServiceRole(db, () => db.query(`SELECT public.process_due_reminders()`));

    const rows = await queryRows<{ type: string; body_ar: string; lead: string }>(
      db,
      `SELECT type, body_ar, payload->>'lead_minutes' AS lead FROM public.notifications
       WHERE booking_id = $1 AND category = 'reminder' AND user_id = $2`,
      [bookingId, IDS.customer],
    );
    const byLead = Object.fromEntries(rows.map((r) => [r.lead, r]));
    expect(byLead["1440"]?.type).toBe("booking_reminder");
    expect(byLead["1440"]?.body_ar).toContain("غدا");
    expect(byLead["60"]?.type).toBe("booking_reminder_soon");
    expect(byLead["60"]?.body_ar).toContain("بعد ساعة");
  });

  it("push worker call has a 20s timeout", () => {
    const sql = readFileSync(path.join(process.cwd(), "supabase/migrations", MIGRATION), "utf8");
    expect(sql).toMatch(/send-push-notifications[\s\S]*timeout_milliseconds := 20000/);
  });
});
