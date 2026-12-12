import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  asUser,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  seedPaymentsForBooking,
  updateBookingStatus,
} from "./booking-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";
import { containsContactInfo } from "@/lib/chat/contactFilter";
import {
  ALLOWED_CONTACT_CASES,
  BLOCKED_CONTACT_CASES,
} from "@/lib/chat/__tests__/contactFilterCases";

/**
 * 20261212140000_chat_filter_expiry_fixes and 20261212170000_chat_filter_expiry_round6:
 * 1) the chat contact filter blocks one phone-shaped run of 8+ digits, not a
 *    digit total, and the JS mirror gives the same answer as the trigger;
 * 2) expire_unpaid_confirmed_bookings skips lessons whose money is held
 *    (a transfer receipt waiting for review), stamps cancelled_at, gives at
 *    least 30 minutes after confirm and 2 hours after a rejected receipt, and
 *    sends its own customer and tutor notifications (no generic duplicate).
 */
const MIGRATION = "20261212170000_chat_filter_expiry_round6.sql";

let db: PGlite;
let conversationId: string;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  // Replaying the migration on top of itself must succeed (idempotent).
  await db.exec(sanitizeMigrationForPglite(readMigrationFile(MIGRATION)));

  const { bookingId } = await seedLifecycleBooking(db);
  await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.conversations WHERE booking_id = $1`,
    [bookingId],
  );
  conversationId = rows[0]!.id;

  // Test-only: runs every body through the real trigger, one subtransaction each.
  await db.exec(`
    CREATE FUNCTION public.__test_contact_blocked(p_conv uuid, p_sender uuid, p_bodies text[])
    RETURNS boolean[] LANGUAGE plpgsql AS $$
    DECLARE
      v_out boolean[] := '{}';
      v_body text;
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', p_sender::text, true);
      FOREACH v_body IN ARRAY p_bodies LOOP
        BEGIN
          INSERT INTO public.messages (conversation_id, sender_id, body) VALUES (p_conv, p_sender, v_body);
          v_out := v_out || false;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM <> 'contact_masked' THEN RAISE; END IF;
          v_out := v_out || true;
        END;
      END LOOP;
      RETURN v_out;
    END $$;
  `);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function dbBlocked(bodies: string[]): Promise<boolean[]> {
  const rows = await queryRows<{ r: boolean[] }>(
    db,
    `SELECT public.__test_contact_blocked($1::uuid, $2::uuid, $3::text[]) AS r`,
    [conversationId, IDS.customer, bodies],
  );
  return rows[0]!.r;
}

describe("messages_block_contact: one phone-shaped run", () => {
  it("allows the reported everyday messages", async () => {
    const bodies = [
      "الحصة 5:30 يوم 12/12 والسعر 1500 جنيه",
      "ممكن يوم 14/12 أو 15/12 الساعة 6",
      "4 حصص × 250 = 1000 جنيه",
      "الصفحات من 120 إلى 135 والواجب صفحة 140",
    ];
    expect(await dbBlocked(bodies)).toEqual([false, false, false, false]);
  });

  it("allows the round 6 everyday messages", async () => {
    const bodies = [
      "الموعد 12/12/2026 10:30",
      "يوم 15/12 10:30",
      "15/12 - 10:30",
      "2026-12-15 17:30",
      "الساعة 10:30, 11:30",
      "السعر من 1500 - 2000 جنيه",
      "المبلغ 250 + 150 + 100 = 500 جنيه",
      "رقم الطلب 34567890",
      "2000 - 2500 جنيه",
      "العام الدراسي 2025 - 2026",
      "1500+2000",
    ];
    expect(await dbBlocked(bodies)).toEqual(bodies.map(() => false));
    // Starts with 1: stays blocked (see contactFilterCases.ts).
    expect(await dbBlocked(["رقم الطلب 12345678"])).toEqual([true]);
    // «+» joins a run: blocked like the live filter.
    expect(await dbBlocked(["010+1234+5678", "0109+87654321", "01/01/2345 6:78"])).toEqual([true, true, true]);
  });

  it("matches the JS mirror on every shared case", async () => {
    const cases = [...BLOCKED_CONTACT_CASES, ...ALLOWED_CONTACT_CASES].map(([, body]) => body);
    expect(await dbBlocked(cases)).toEqual(cases.map((b) => containsContactInfo(b)));
  });

  it("matches the JS mirror on random digit, separator and date mixes", async () => {
    const alphabet = [
      ..."0123456789", "٠", "٥", "۹", " ", "\u00a0", "\t", "  ", "\u2014", "٫", "-", "–", ".", "/", ":", ",", "،",
      "(", ")", "+", "*", "_", "\n", "|", "~", "#", "=", '"', "\u061b", "\u0640", "...", " ، ", "يوم", "و", "x",
      "😀", "12/12", "10:30", "2026-12-12", "12/12/2026 10:30", " - ", " + ", ", ", "\u060c ", " = ", "\ue000",
      "15/12 - 10:30", "10:30, 11:30", "1500", "34567890", "12345678", "0", "20", "+20", "010",
      "2025-2026", "2025/2026", "1999", "6:78", "24:00", "23:59", "01/01/2345", "12/12/26", "0109+",
    ];
    let seed = 20261212;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const bodies: string[] = [];
    for (let i = 0; i < 1200; i++) {
      let s = String(rand(10));
      const len = 4 + rand(18);
      for (let j = 0; j < len; j++) s += alphabet[rand(alphabet.length)];
      bodies.push(s);
    }
    const expected = bodies.map((b) => containsContactInfo(b));
    const actual = await dbBlocked(bodies);
    const mismatches = bodies.filter((_, i) => actual[i] !== expected[i]);
    expect(mismatches).toEqual([]);
    // The sample covers both outcomes.
    expect(expected.some(Boolean)).toBe(true);
    expect(expected.some((b) => !b)).toBe(true);
  });

  it("stays fast on long adversarial input", async () => {
    const started = Date.now();
    await dbBlocked([
      "1234567   ".repeat(190),
      "12/12 - ".repeat(240),
      "1:1".repeat(600),
      "12 - ".repeat(400),
      "1, ".repeat(600),
      "34567890 ".repeat(200),
    ]);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("keeps the trigger function's settings and grants", async () => {
    const rows = await queryRows<{ secdef: boolean; config: string[]; anon: boolean }>(
      db,
      `SELECT p.prosecdef AS secdef, p.proconfig AS config,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon
         FROM pg_proc p WHERE p.oid = 'public.tg_messages_block_contact()'::regprocedure`,
    );
    expect(rows[0]!.secdef).toBe(false);
    expect(rows[0]!.config).toEqual(["search_path=public"]);
  });
});

async function makeOnline(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings SET service_mode = 'online' WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function confirmedOnlineLesson(receipt: { withProof: boolean }): Promise<string> {
  const { bookingId } = await seedLifecycleBooking(db);
  await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
  // Payments first: an online booking refuses the seeded cash row.
  await addTransferReceipt(bookingId, receipt.withProof);
  await makeOnline(bookingId);
  // The seeded slot is in the past, so the payment deadline has passed.
  return bookingId;
}

/** Same shape as the transfer receipt in f5-admin-payment-counts.test.ts. */
async function addTransferReceipt(bookingId: string, withProof: boolean) {
  const { cashId, paymobId } = await seedPaymentsForBooking(db, bookingId);
  await asServiceRole(db, async () => {
    await db.query(`DELETE FROM public.payments WHERE id = $1`, [cashId]);
    await db.query(
      `UPDATE public.payments
          SET status = 'pending_review', payment_method_type = 'manual_transfer',
              payment_method_code = 'instapay', method = 'instapay', proof_path = $2
        WHERE id = $1`,
      [paymobId, withProof ? "customer/receipt.jpg" : null],
    );
  });
}

async function expire(): Promise<number> {
  const rows = await asServiceRole(db, () =>
    queryRows<{ n: number }>(db, `SELECT public.expire_unpaid_confirmed_bookings()::int AS n`),
  );
  return rows[0]!.n;
}

/** Test-only: moves the lesson and its confirm time without the booking triggers. */
async function setTimes(bookingId: string, startIn: string, confirmedAgo: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER USER;
    UPDATE public.bookings
       SET start_at = now() + interval '${startIn}', end_at = now() + interval '${startIn}' + interval '1 hour',
           status_changed_at = now() - interval '${confirmedAgo}'
     WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER USER;
  `);
}

async function bookingRow(bookingId: string) {
  const rows = await queryRows<{ status: string; cancelled_at: string | null; cancelled_by: string | null }>(
    db,
    `SELECT status::text, cancelled_at::text, cancelled_by::text FROM public.bookings WHERE id = $1`,
    [bookingId],
  );
  return rows[0]!;
}

describe("expire_unpaid_confirmed_bookings", () => {
  it("keeps a lesson with a transfer receipt waiting for review", async () => {
    const held = await confirmedOnlineLesson({ withProof: true });
    const heldRows = await queryRows<{ h: boolean }>(
      db,
      `SELECT public.booking_money_held($1) AS h`,
      [held],
    );
    expect(heldRows[0]!.h).toBe(true);

    await expire();
    expect((await bookingRow(held)).status).toBe("confirmed");
  });

  it("cancels an unpaid lesson, stamps cancelled_at, and adds no fee, debt or cancellation row", async () => {
    // A transfer started without a receipt is not money held.
    const unpaid = await confirmedOnlineLesson({ withProof: false });

    expect(await expire()).toBeGreaterThanOrEqual(1);
    const row = await bookingRow(unpaid);
    expect(row.status).toBe("cancelled");
    expect(row.cancelled_at).not.toBeNull();
    expect(row.cancelled_by).toBeNull();

    const side = await queryRows<{ c: number; d: number }>(
      db,
      `SELECT (SELECT count(*) FROM public.booking_cancellations WHERE booking_id = $1)::int AS c,
              (SELECT count(*) FROM public.customer_debts WHERE booking_id = $1)::int AS d`,
      [unpaid],
    );
    expect(side[0]).toEqual({ c: 0, d: 0 });

    // Re-running changes nothing.
    await expire();
    expect((await bookingRow(unpaid)).status).toBe("cancelled");
  });

  it("gives 2 hours after a rejected transfer receipt, never past the before-start margin", async () => {
    // Lesson in 3 days, confirmed 30 days ago: the confirm deadline has passed.
    const bookingId = await confirmedOnlineLesson({ withProof: true });
    await setTimes(bookingId, "3 days", "30 days");
    const reject = (ago: string) =>
      asServiceRole(db, () =>
        db.query(
          `UPDATE public.payments SET status = 'rejected', reviewed_at = now() - $2::interval
            WHERE booking_id = $1`,
          [bookingId, ago],
        ),
      );

    await reject("30 minutes");
    await expire();
    expect((await bookingRow(bookingId)).status).toBe("confirmed");

    await reject("3 hours");
    await expire();
    const row = await bookingRow(bookingId);
    expect(row.status).toBe("cancelled");
    expect(row.cancelled_at).not.toBeNull();
  });

  it("gives no grace once the before-start margin has passed", async () => {
    // Seeded slot is in the past, so start_at minus the margin is already gone.
    const bookingId = await confirmedOnlineLesson({ withProof: true });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.payments SET status = 'rejected', reviewed_at = now() - interval '5 minutes'
          WHERE booking_id = $1`,
        [bookingId],
      ),
    );
    await expire();
    expect((await bookingRow(bookingId)).status).toBe("cancelled");
  });

  it("gives at least 30 minutes to pay after the tutor confirms", async () => {
    // Lesson in 50 minutes: start − 60 minutes is already past.
    const bookingId = await confirmedOnlineLesson({ withProof: false });
    await setTimes(bookingId, "50 minutes", "10 minutes");
    await expire();
    expect((await bookingRow(bookingId)).status).toBe("confirmed");

    await setTimes(bookingId, "50 minutes", "40 minutes");
    await expire();
    expect((await bookingRow(bookingId)).status).toBe("cancelled");
  });

  it("never keeps the deadline after the lesson start", async () => {
    // Confirmed 20 minutes ago, lesson started 1 minute ago.
    const bookingId = await confirmedOnlineLesson({ withProof: false });
    await setTimes(bookingId, "-1 minutes", "20 minutes");
    await expire();
    expect((await bookingRow(bookingId)).status).toBe("cancelled");
  });

  it("sends one customer and one tutor notification, without the generic one", async () => {
    const bookingId = await confirmedOnlineLesson({ withProof: false });
    await expire();
    expect((await bookingRow(bookingId)).status).toBe("cancelled");

    const rows = await queryRows<{
      user_id: string;
      title_ar: string;
      body_ar: string;
      title_en: string;
      category: string;
      deep_link: string;
      reason: string | null;
    }>(
      db,
      `SELECT user_id::text, title_ar, body_ar, title_en, category, deep_link, payload->>'reason' AS reason
         FROM public.notifications
        WHERE booking_id = $1 AND type = 'booking_cancelled'
        ORDER BY (user_id = $2) DESC`,
      [bookingId, IDS.customer],
    );
    expect(rows).toEqual([
      {
        user_id: IDS.customer,
        title_ar: "انتهت مهلة الدفع فألغينا الحجز",
        body_ar: "لم يصلنا الدفع قبل نهاية المهلة، ويمكنك حجز موعد جديد",
        title_en: "Payment time ended, booking cancelled",
        category: "booking",
        deep_link: `/online/lessons/${bookingId}`,
        reason: "unpaid_expired",
      },
      {
        user_id: IDS.providerUser,
        title_ar: "ألغي الحجز لعدم الدفع",
        body_ar: "لم يدفع العميل قبل نهاية المهلة، فألغي هذا الحجز تلقائيا",
        title_en: "Booking cancelled for non-payment",
        category: "booking",
        deep_link: `/online/lessons/${bookingId}`,
        reason: "unpaid_expired",
      },
    ]);

    // The flag does not leak: a later cancel in the same session still notifies.
    const flag = await queryRows<{ v: string | null }>(
      db,
      `SELECT current_setting('app.unpaid_expiry_in_progress', true) AS v`,
    );
    expect(flag[0]!.v === null || flag[0]!.v === "" || flag[0]!.v === "off").toBe(true);
  });

  it("gives the tutor the rejected receipt time through provider_booking_payment", async () => {
    const bookingId = await confirmedOnlineLesson({ withProof: true });
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.payments SET status = 'rejected', reviewed_at = '2030-01-01T10:00:00Z'
          WHERE booking_id = $1`,
        [bookingId],
      ),
    );
    const rows = await asUser(db, IDS.providerUser, () =>
      queryRows<{ r: { status: string; receipt_rejected_at: string | null } }>(
        db,
        `SELECT public.provider_booking_payment($1) AS r`,
        [bookingId],
      ),
    );
    expect(rows[0]!.r.status).toBe("rejected");
    expect(new Date(rows[0]!.r.receipt_rejected_at!).toISOString()).toBe("2030-01-01T10:00:00.000Z");

    const grants = await queryRows<{ secdef: boolean; anon: boolean; auth: boolean }>(
      db,
      `SELECT p.prosecdef AS secdef,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
         FROM pg_proc p WHERE p.oid = 'public.provider_booking_payment(uuid)'::regprocedure`,
    );
    expect(grants[0]).toEqual({ secdef: true, anon: false, auth: true });
  });

  it("keeps the function SECURITY DEFINER and closed to app roles", async () => {
    const rows = await queryRows<{ secdef: boolean; config: string[]; anon: boolean; auth: boolean }>(
      db,
      `SELECT p.prosecdef AS secdef, p.proconfig AS config,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
         FROM pg_proc p WHERE p.oid = 'public.expire_unpaid_confirmed_bookings()'::regprocedure`,
    );
    expect(rows[0]).toEqual({ secdef: true, config: ["search_path=public"], anon: false, auth: false });
  });
});
