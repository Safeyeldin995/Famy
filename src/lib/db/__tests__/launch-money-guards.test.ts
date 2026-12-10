import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
  updateBookingStatus,
} from "./booking-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

/** 20261210130000_launch_money_guards.sql */
const MIGRATION = "20261210130000_launch_money_guards.sql";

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

async function makeOnline(bookingId: string, endsAt: Date) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings
    SET service_mode = 'online',
        start_at = timestamptz '${endsAt.toISOString()}' - interval '1 hour',
        end_at = timestamptz '${endsAt.toISOString()}',
        online_session_outcome = NULL,
        price_total = 200,
        price_provider_net = 160
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function seedCapturedPaymob(bookingId: string): Promise<string> {
  const method = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.payment_methods WHERE code = 'paymob' LIMIT 1",
  );
  const id = randomUUID();
  await asServiceRole(db, async () => {
    await db.exec("UPDATE public.payment_methods SET is_active = true WHERE code = 'paymob'");
    await db.query(
      `INSERT INTO public.payments (
         id, booking_id, customer_id, amount, status, payment_method_id,
         payment_method_type, payment_method_code, method, currency, metadata
       )
       SELECT $1, b.id, b.customer_id, b.price_total, 'pending', $3, 'online', 'paymob', 'paymob', 'EGP', '{}'::jsonb
       FROM public.bookings b WHERE b.id = $2`,
      [id, bookingId, method[0]!.id],
    );
    await db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${id}';
    `);
  });
  return id;
}

/** Online lesson that ended 10 minutes ago, paid by card; still confirmed. */
async function paidOnlineLesson(): Promise<{ bookingId: string; paymentId: string }> {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  await makeOnline(bookingId, new Date(Date.now() - 10 * 60_000));
  const paymentId = await seedCapturedPaymob(bookingId);
  return { bookingId, paymentId };
}

async function completeAsSystem(bookingId: string) {
  await asServiceRole(db, () =>
    db.query(
      "UPDATE public.bookings SET status = 'completed', completed_at = now() WHERE id = $1",
      [bookingId],
    ),
  );
}

async function report(bookingId: string, userId: string = IDS.customer): Promise<string> {
  const r = await tryAsUser(
    db,
    userId,
    "SELECT public.report_online_lesson_issue($1, 'connection', $2) AS id",
    [bookingId, "The connection kept dropping during the lesson."],
  );
  expect(r.error).toBeUndefined();
  return r.rows?.[0]?.id as string;
}

async function closeReport(reportId: string, status: "resolved" | "rejected") {
  return tryAsUser(
    db,
    IDS.adminUser,
    "SELECT public.admin_resolve_online_lesson_issue($1, $2, 'Checked the lesson logs.')",
    [reportId, status],
  );
}

async function held(bookingId: string): Promise<boolean> {
  const rows = await queryRows<{ h: boolean }>(
    db,
    "SELECT provider_payout_held AS h FROM public.bookings WHERE id = $1",
    [bookingId],
  );
  return rows[0]!.h;
}

/** Ledger rows for a booking: "kind:direction:note" -> sum. */
async function ledger(bookingId: string) {
  const rows = await queryRows<{ kind: string; direction: string; note: string | null; n: string; s: string }>(
    db,
    `SELECT kind, direction, note, count(*)::text AS n, sum(amount)::text AS s
     FROM public.provider_ledger_entries WHERE booking_id = $1
     GROUP BY kind, direction, note`,
    [bookingId],
  );
  const net = rows.reduce(
    (acc, r) => acc + (r.direction === "credit" ? Number(r.s) : -Number(r.s)),
    0,
  );
  const count = (kind: string, direction: string, notePrefix?: string) =>
    rows
      .filter(
        (r) =>
          r.kind === kind &&
          r.direction === direction &&
          (notePrefix === undefined || (r.note ?? "").startsWith(notePrefix)),
      )
      .reduce((acc, r) => acc + Number(r.n), 0);
  return { net, count };
}

describe("bookings: direct API writes limited to client columns", () => {
  it("rejects customer and tutor writes to money and outcome columns", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const attempts: Array<[string, string]> = [
      [IDS.customer, "online_session_outcome = 'provider_absent'"],
      [IDS.customer, "online_participant_minutes = 60"],
      [IDS.customer, "deleted_at = now()"],
      [IDS.customer, "currency = 'USD'"],
      [IDS.customer, "payment_id = NULL, coupon_id = gen_random_uuid()"],
      [IDS.providerUser, "provider_payout_held = true"],
      [IDS.providerUser, "created_at = now() - interval '1 year'"],
      [IDS.providerUser, "online_session_outcome = 'completed'"],
    ];
    for (const [user, set] of attempts) {
      const r = await tryAsUser(db, user, `UPDATE public.bookings SET ${set} WHERE id = $1`, [bookingId]);
      expect(r.ok, set).toBe(false);
      expect(r.error, set).toMatch(/BOOKING_FIELD_LOCKED/);
    }
    const row = await queryRows<{ outcome: string | null; held: boolean; deleted: string | null; currency: string }>(
      db,
      `SELECT online_session_outcome AS outcome, provider_payout_held AS held,
              deleted_at::text AS deleted, currency
       FROM public.bookings WHERE id = $1`,
      [bookingId],
    );
    expect(row[0]).toMatchObject({ outcome: null, held: false, deleted: null });
    expect(row[0]!.currency).not.toBe("USD");
  });

  it("keeps the app writes working", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "pending" });
    const notes = await tryAsUser(
      db,
      IDS.customer,
      "UPDATE public.bookings SET notes = 'Ring the bell twice' WHERE id = $1 RETURNING id",
      [bookingId],
    );
    // No app edits notes after booking, so a direct write is refused.
    expect(notes.error).toBeDefined();

    // Provider status patch with a reason, the same shape the apps send.
    const confirm = await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
    expect(confirm.error).toBeUndefined();
    const onTheWay = await tryAsUser(
      db,
      IDS.providerUser,
      "UPDATE public.bookings SET status = 'on_the_way', no_show_reason = NULL WHERE id = $1 RETURNING status::text AS s",
      [bookingId],
    );
    expect(onTheWay.error).toBeUndefined();
    expect(onTheWay.rows?.[0]?.s).toBe("on_the_way");
  });

  it("keeps existing guard errors for columns those guards own", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const price = await tryAsUser(
      db,
      IDS.customer,
      "UPDATE public.bookings SET price_total = 1 WHERE id = $1",
      [bookingId],
    );
    expect(price.error).toMatch(/pricing cannot be changed/);
  });

  it("lets admins and the service role write directly", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const admin = await tryAsUser(
      db,
      IDS.adminUser,
      "UPDATE public.bookings SET provider_payout_held = true WHERE id = $1",
      [bookingId],
    );
    expect(admin.error).toBeUndefined();
    expect(await held(bookingId)).toBe(true);
    await asServiceRole(db, () =>
      db.query("UPDATE public.bookings SET provider_payout_held = false WHERE id = $1", [bookingId]),
    );
    expect(await held(bookingId)).toBe(false);
  });

  it("keeps SECURITY DEFINER booking RPCs working for participants", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const reason = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.cancellation_reasons
       WHERE is_active AND actor_type IN ('customer', 'any') AND NOT requires_note
         AND 'confirmed' = ANY(applicable_statuses)
       ORDER BY display_order LIMIT 1`,
    );
    const cancel = await tryAsUser(
      db,
      IDS.customer,
      "SELECT public.cancel_booking($1::uuid, $2::uuid, NULL)",
      [bookingId, reason[0]!.id],
    );
    expect(cancel.error).toBeUndefined();
    const rows = await queryRows<{ s: string }>(
      db,
      "SELECT status::text AS s FROM public.bookings WHERE id = $1",
      [bookingId],
    );
    expect(rows[0]?.s).toBe("cancelled");
  });
});

describe("lesson report payout hold is released when the report closes", () => {
  it("resolved report on a completed lesson: hold debit reversed once", async () => {
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    expect((await ledger(bookingId)).net).toBeCloseTo(160, 2);

    const reportId = await report(bookingId);
    expect(await held(bookingId)).toBe(true);
    expect((await ledger(bookingId)).net).toBeCloseTo(0, 2);

    const closed = await closeReport(reportId, "resolved");
    expect(closed.error).toBeUndefined();
    expect(await held(bookingId)).toBe(false);
    const after = await ledger(bookingId);
    expect(after.net).toBeCloseTo(160, 2);
    expect(after.count("adjustment", "credit", "lesson_report_release:")).toBe(1);
    expect(after.count("online_provider_share", "credit")).toBe(1);

    // Closing again is refused; a direct re-run changes nothing.
    expect((await closeReport(reportId, "resolved")).ok).toBe(false);
    const rerun = await queryRows<{ r: string }>(
      db,
      "SELECT public.online_lesson_release_payout_hold($1, false) AS r",
      [bookingId],
    );
    expect(rerun[0]?.r).toBe("not_held");
    expect((await ledger(bookingId)).count("adjustment", "credit", "lesson_report_release:")).toBe(1);
  });

  it("rejected report filed before completion: share applied when closed", async () => {
    const { bookingId } = await paidOnlineLesson();
    const reportId = await report(bookingId);
    expect(await held(bookingId)).toBe(true);

    await completeAsSystem(bookingId);
    expect((await ledger(bookingId)).count("online_provider_share", "credit")).toBe(0);

    const closed = await closeReport(reportId, "rejected");
    expect(closed.error).toBeUndefined();
    expect(await held(bookingId)).toBe(false);
    const after = await ledger(bookingId);
    expect(after.count("online_provider_share", "credit")).toBe(1);
    expect(after.net).toBeCloseTo(160, 2);
  });

  it("keeps the hold while another report on the booking is open", async () => {
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const customerReport = await report(bookingId, IDS.customer);
    const tutorReport = await report(bookingId, IDS.providerUser);

    expect((await closeReport(customerReport, "rejected")).error).toBeUndefined();
    expect(await held(bookingId)).toBe(true);
    expect((await ledger(bookingId)).net).toBeCloseTo(0, 2);

    expect((await closeReport(tutorReport, "resolved")).error).toBeUndefined();
    expect(await held(bookingId)).toBe(false);
    expect((await ledger(bookingId)).net).toBeCloseTo(160, 2);
  });

  it("a goodwill lesson refund does not withhold the tutor's share", async () => {
    const { bookingId, paymentId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const reportId = await report(bookingId);
    await db.query(
      `SELECT public.customer_wallet_insert_entry(
         $1, 'credit', 200, 'admin_lesson_refund', $2, $3, $4, $5, '{}'::jsonb)`,
      [IDS.customer, bookingId, paymentId, IDS.adminUser, randomUUID()],
    );

    expect((await closeReport(reportId, "resolved")).error).toBeUndefined();
    expect(await held(bookingId)).toBe(false);
    const after = await ledger(bookingId);
    expect(after.net).toBeCloseTo(160, 2);
    expect(after.count("adjustment", "credit", "lesson_report_release:")).toBe(1);
  });

  it("is not callable by signed-in users", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    const r = await tryAsUser(
      db,
      IDS.providerUser,
      "SELECT public.online_lesson_release_payout_hold($1, true)",
      [bookingId],
    );
    expect(r.ok).toBe(false);
  });

  it("one-time repair releases bookings held with only closed reports, idempotently", async () => {
    // Pre-fix state: report closed by the old RPC, hold left in place.
    const { bookingId } = await paidOnlineLesson();
    await completeAsSystem(bookingId);
    const reportId = await report(bookingId);
    await db.query(
      `UPDATE public.online_lesson_issue_reports
       SET status = 'resolved', admin_notes = 'old close', resolved_at = now()
       WHERE id = $1`,
      [reportId],
    );
    // Still open elsewhere: must stay held.
    const open = await paidOnlineLesson();
    await completeAsSystem(open.bookingId);
    await report(open.bookingId);

    expect(await held(bookingId)).toBe(true);
    await rerunMigration();
    expect(await held(bookingId)).toBe(false);
    expect(await held(open.bookingId)).toBe(true);
    expect((await ledger(bookingId)).net).toBeCloseTo(160, 2);

    await rerunMigration();
    const after = await ledger(bookingId);
    expect(after.count("adjustment", "credit", "lesson_report_release:")).toBe(1);
    expect(after.net).toBeCloseTo(160, 2);
    expect(await held(open.bookingId)).toBe(true);
  });
});

describe("expire_unpaid_confirmed_bookings schedule", () => {
  it("runs every 5 minutes, one job after re-runs", async () => {
    await rerunMigration();
    const jobs = await queryRows<{ schedule: string; command: string }>(
      db,
      "SELECT schedule, command FROM cron.job WHERE jobname = 'famy-expire-unpaid-confirmed-bookings'",
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.schedule).toBe("*/5 * * * *");
    expect(jobs[0]!.command).toContain("public.expire_unpaid_confirmed_bookings()");
  });
});

describe("providers: hourly rate and cancellation counter locked", () => {
  it("rejects provider writes and keeps other profile edits", async () => {
    await seedLifecycleBooking(db, { status: "pending" });
    for (const set of ["hourly_rate = 9999", "paid_booking_cancellations = 0", "paid_booking_cancellations = 5"]) {
      const r = await tryAsUser(
        db,
        IDS.providerUser,
        `UPDATE public.providers SET ${set} WHERE id = $1 RETURNING id`,
        [IDS.provider],
      );
      if (set === "paid_booking_cancellations = 0") {
        // Unchanged value (seed is 0): allowed no-op.
        expect(r.error).toBeUndefined();
        continue;
      }
      expect(r.ok, set).toBe(false);
      expect(r.error, set).toMatch(/PROVIDER_FIELD_LOCKED/);
    }
    const bio = await tryAsUser(
      db,
      IDS.providerUser,
      "UPDATE public.providers SET bio_en = 'Updated bio', buffer_minutes = 15 WHERE id = $1 RETURNING id",
      [IDS.provider],
    );
    expect(bio.error).toBeUndefined();
    expect(bio.rows?.length).toBe(1);
  });

  it("lets admins change them", async () => {
    await seedLifecycleBooking(db, { status: "pending" });
    const r = await tryAsUser(
      db,
      IDS.adminUser,
      "UPDATE public.providers SET hourly_rate = 175, paid_booking_cancellations = 1 WHERE id = $1 RETURNING hourly_rate::text AS r",
      [IDS.provider],
    );
    expect(r.error).toBeUndefined();
    expect(Number(r.rows?.[0]?.r)).toBe(175);
    await db.query(
      "UPDATE public.providers SET hourly_rate = 150, paid_booking_cancellations = 0 WHERE id = $1",
      [IDS.provider],
    );
  });
});

describe("archive_expired_promo_codes privileges", () => {
  it("is cron/service-role only", async () => {
    const rows = await queryRows<{ auth: boolean; anon: boolean; svc: boolean }>(
      db,
      `SELECT has_function_privilege('authenticated', 'public.archive_expired_promo_codes()', 'EXECUTE') AS auth,
              has_function_privilege('anon', 'public.archive_expired_promo_codes()', 'EXECUTE') AS anon,
              has_function_privilege('service_role', 'public.archive_expired_promo_codes()', 'EXECUTE') AS svc`,
    );
    expect(rows[0]).toEqual({ auth: false, anon: false, svc: true });
    const call = await tryAsUser(db, IDS.customer, "SELECT public.archive_expired_promo_codes()");
    expect(call.ok).toBe(false);
  });
});
