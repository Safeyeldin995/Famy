/**
 * 20261226100000_payment_received_lesson_or_booking.sql: the provider's "paid and
 * ready" notification says lesson for a lesson and booking for anything else,
 * instead of «الحصة أو الحجز». Email, push and in-app all read this one row.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
} from "./booking-lifecycle.harness";
import { readMigration } from "./push-notifications.harness";
import { applySql } from "./monitoring-privilege-harness";

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function paidNotes(categorySlug: string | null, mode: "in_person" | "online" = "in_person") {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  const { paymobId } = await seedPaymentsForBooking(db, bookingId);
  const original = (
    await queryRows<{ id: string; slug: string }>(
      db,
      `SELECT c.id::text, c.slug FROM public.bookings b JOIN public.services s ON s.id = b.service_id
         JOIN public.categories c ON c.id = s.category_id WHERE b.id = $1`,
      [bookingId],
    )
  )[0]!;
  // Point the service at the wanted category for this capture only.
  const move = (categoryId: string) =>
    db.exec(`SET session_replication_role = replica;
      UPDATE public.services SET category_id = '${categoryId}'
       WHERE id = (SELECT service_id FROM public.bookings WHERE id = '${bookingId}');
      UPDATE public.bookings SET service_mode = '${mode}' WHERE id = '${bookingId}';
      SET session_replication_role = origin;`);
  const target = categorySlug
    ? (
        await queryRows<{ id: string }>(
          db,
          `SELECT id::text FROM public.categories WHERE slug = $1`,
          [categorySlug],
        )
      )[0]!.id
    : original.id;
  await move(target);
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
      SELECT set_config('app.ledger_internal_capture', 'off', true);
    `),
  );
  await move(original.id);
  const rows = await queryRows<Record<string, string>>(
    db,
    `SELECT user_id::text, title, title_ar, title_en, body, body_ar, body_en
       FROM public.notifications WHERE booking_id = $1 AND type = 'payment_received'`,
    [bookingId],
  );
  return {
    provider: rows.find((r) => r.user_id === IDS.providerUser)!,
    customer: rows.find((r) => r.user_id === IDS.customer)!,
  };
}

const LESSON = {
  title: "Lesson paid",
  title_en: "Lesson paid",
  title_ar: "تم دفع الحصة",
  body: "Payment is in — this lesson is ready to go.",
  body_en: "Payment is in — this lesson is ready to go.",
  body_ar: "تم دفع الحصة وهي جاهزة",
};
const BOOKING = {
  title: "Booking paid",
  title_en: "Booking paid",
  title_ar: "تم دفع الحجز",
  body: "Payment is in — this booking is ready to go.",
  body_en: "Payment is in — this booking is ready to go.",
  body_ar: "تم دفع الحجز وهو جاهز",
};

describe("provider payment_received copy", () => {
  it("says booking for a babysitting booking", async () => {
    expect((await paidNotes("babysitting")).provider).toMatchObject(BOOKING);
  });

  it.each(["tutoring", "quran", "music", "languages"])(
    "says lesson for a %s booking",
    async (slug) => {
      expect((await paidNotes(slug)).provider).toMatchObject(LESSON);
    },
  );

  it("says lesson for an online booking outside the teaching categories", async () => {
    expect((await paidNotes("babysitting", "online")).provider).toMatchObject(LESSON);
  });

  it("does not change the customer's message", async () => {
    expect((await paidNotes("quran")).customer).toMatchObject({
      title_ar: "تم الدفع",
      body_ar: "تم تأكيد دفع حجزك",
    });
  });

  it("is safe to re-run and keeps the function closed to users", async () => {
    const def = () =>
      queryRows<{ d: string; acl: string }>(
        db,
        `SELECT pg_get_functiondef(p.oid) AS d, p.proacl::text AS acl FROM pg_proc p
          WHERE p.proname = 'notify_payment_status_change'`,
      );
    const before = await def();
    await applySql(db, readMigration("20261226100000_payment_received_lesson_or_booking.sql"));
    expect(await def()).toEqual(before);
    for (const role of ["anon", "authenticated"]) {
      const [r] = await queryRows<{ ok: boolean }>(
        db,
        `SELECT has_function_privilege($1, 'public.notify_payment_status_change(public.payments)', 'EXECUTE') AS ok`,
        [role],
      );
      expect(r!.ok).toBe(false);
    }
  });
});
