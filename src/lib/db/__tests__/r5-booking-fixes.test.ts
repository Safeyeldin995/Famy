import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  IDS as BOOKING_IDS,
  bookingStatus,
  createBookingLifecycleDb,
  seedLifecycleBooking,
  setBookingStatusAsSystem,
  tryAsUser as tryAsBookingUser,
  updateBookingStatus,
} from "./booking-lifecycle.harness";
import {
  IDS,
  createProviderLifecycleDb,
  queryRows,
  seedDraftProvider,
  tryAsUser,
} from "./provider-lifecycle.harness";

// Audit round 5 (app): #679 online lessons have no travel steps, #680 the
// provider's customer no-show report, #685 online prices only where online is
// open, #687 switched-off services and public reads of provider_services.

describe("r5 booking lifecycle (#679, #680)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createBookingLifecycleDb();
  }, 180_000);

  afterAll(async () => {
    await db?.close();
  });

  beforeEach(async () => {
    await db.exec("BEGIN");
  });

  afterEach(async () => {
    await db.exec("ROLLBACK");
  });

  async function onlineConfirmedBooking(): Promise<string> {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    // service_mode is locked after creation; the fixture flips it with the lock off
    // (inside the test transaction, rolled back after each test).
    await db.exec("ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode");
    await db.query(`UPDATE public.bookings SET service_mode = 'online' WHERE id = $1`, [bookingId]);
    await db.exec("ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode");
    return bookingId;
  }

  it("refuses on the way, arrived and arrival confirmed for an online lesson", async () => {
    const bookingId = await onlineConfirmedBooking();
    const onTheWay = await updateBookingStatus(
      db,
      BOOKING_IDS.providerUser,
      bookingId,
      "on_the_way",
    );
    expect(onTheWay.ok).toBe(false);
    expect(onTheWay.error).toMatch(/BOOKING_ONLINE_NO_TRAVEL_STEPS/);
    expect(await bookingStatus(db, bookingId)).toBe("confirmed");

    // Even from a state an older app may have reached already.
    await setBookingStatusAsSystem(db, bookingId, "on_the_way");
    const arrived = await updateBookingStatus(db, BOOKING_IDS.providerUser, bookingId, "arrived");
    expect(arrived.error).toMatch(/BOOKING_ONLINE_NO_TRAVEL_STEPS/);
  });

  it("refuses the admin too, and leaves cancel and in-person steps alone", async () => {
    const bookingId = await onlineConfirmedBooking();
    const admin = await updateBookingStatus(db, BOOKING_IDS.adminUser, bookingId, "on_the_way");
    expect(admin.error).toMatch(/BOOKING_ONLINE_NO_TRAVEL_STEPS/);

    const { bookingId: inPerson } = await seedLifecycleBooking(db, { status: "confirmed" });
    const ok = await updateBookingStatus(db, BOOKING_IDS.providerUser, inPerson, "on_the_way");
    expect(ok.ok).toBe(true);
    expect(await bookingStatus(db, inPerson)).toBe("on_the_way");
  });

  it("lets the provider report the customer missing on an in-person booking", async () => {
    const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
    expect(
      (await updateBookingStatus(db, BOOKING_IDS.providerUser, bookingId, "on_the_way")).ok,
    ).toBe(true);
    expect((await updateBookingStatus(db, BOOKING_IDS.providerUser, bookingId, "arrived")).ok).toBe(
      true,
    );
    const report = await tryAsBookingUser(
      db,
      BOOKING_IDS.providerUser,
      `SELECT public.report_no_show($1, 'وصلت ومحدش فتح', '{}'::text[]) AS id`,
      [bookingId],
    );
    expect(report.ok).toBe(true);
    expect(await bookingStatus(db, bookingId)).toBe("no_show");
    const rows = await queryRows<{ reported_party: string; reporter_role: string; status: string }>(
      db,
      `SELECT reported_party, reporter_role, status FROM public.no_show_reports WHERE booking_id = $1`,
      [bookingId],
    );
    expect(rows).toEqual([
      { reported_party: "customer", reporter_role: "provider", status: "open" },
    ]);
    // The provider sees their own report (the app hides the button while it is open).
    const own = await tryAsBookingUser(
      db,
      BOOKING_IDS.providerUser,
      `SELECT status FROM public.no_show_reports WHERE booking_id = $1`,
      [bookingId],
    );
    expect(own.rows).toEqual([{ status: "open" }]);
  });
});

describe("r5 provider services (#685, #687)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createProviderLifecycleDb();
  }, 180_000);

  afterAll(async () => {
    await db?.close();
  });

  beforeEach(async () => {
    await db.exec("BEGIN");
  });

  afterEach(async () => {
    await db.exec("ROLLBACK");
  });

  async function one<T extends Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<T> {
    const rows = await queryRows<T>(db, sql, params);
    if (!rows[0]) throw new Error(`missing row for ${sql}`);
    return rows[0];
  }

  async function approveProvider() {
    await db.exec(`
      SELECT set_config('app.onboarding_status_transition', '1', true);
      UPDATE public.providers SET onboarding_status = 'APPROVED', offering_mode = 'both'
       WHERE id = '${IDS.provider}';
      SELECT set_config('app.onboarding_status_transition', '', true);
    `);
  }

  async function asAnonRows<T extends Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ ok: boolean; rows?: T[]; error?: string }> {
    await db.exec("SAVEPOINT r5_anon");
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub', '', true)");
      await db.exec("SET LOCAL ROLE anon");
      const rows = await queryRows<T>(db, sql, params);
      await db.exec("RESET ROLE");
      await db.exec("RELEASE SAVEPOINT r5_anon");
      return { ok: true, rows };
    } catch (error) {
      await db.exec("ROLLBACK TO SAVEPOINT r5_anon");
      await db.exec("RELEASE SAVEPOINT r5_anon");
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  it("refuses a switched-off service for a provider still applying, not a live one", async () => {
    await seedDraftProvider(db);
    // The replay harness switches school tutoring back on for older suites; launch has it off.
    await db.exec(`UPDATE public.categories SET is_active = false WHERE slug = 'tutoring'`);
    const tutoring = await one<{ id: string; active: boolean }>(
      `SELECT s.id, c.is_active AS active FROM public.services s
         JOIN public.categories c ON c.id = s.category_id WHERE s.slug = 'homework-support'`,
    );
    expect(tutoring.active).toBe(false);
    const refused = await tryAsUser(
      db,
      IDS.providerUser,
      `INSERT INTO public.provider_services (provider_id, service_id, status) VALUES ($1, $2, 'pending')`,
      [IDS.provider, tutoring.id],
    );
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/PROVIDER_SERVICE_INACTIVE/);

    const live = await one<{ id: string }>(
      `SELECT id FROM public.services WHERE slug = 'overnight-babysitting'`,
    );
    const added = await tryAsUser(
      db,
      IDS.providerUser,
      `INSERT INTO public.provider_services (provider_id, service_id, status) VALUES ($1, $2, 'pending')`,
      [IDS.provider, live.id],
    );
    expect(added.ok).toBe(true);
  });

  it("keeps public reads to approved offers of approved providers, without private columns", async () => {
    const seed = await seedDraftProvider(db);
    await db.query(`SELECT set_config('app.provider_service_lifecycle', '1', true)`);
    await db.query(
      `UPDATE public.provider_services SET status = 'approved', price_change_reason = 'note to admin'
        WHERE id = $1`,
      [seed.providerServiceId],
    );
    const publicSelect = `SELECT id FROM public.provider_services WHERE provider_id = $1`;

    // Still applying: nothing is public, even an approved row.
    expect((await asAnonRows(publicSelect, [IDS.provider])).rows).toEqual([]);
    expect((await tryAsUser(db, IDS.customer, publicSelect, [IDS.provider])).rows).toEqual([]);
    // The owner still sees their rows.
    expect((await tryAsUser(db, IDS.providerUser, publicSelect, [IDS.provider])).rows).toHaveLength(
      1,
    );

    await approveProvider();
    expect((await asAnonRows(publicSelect, [IDS.provider])).rows).toEqual([
      { id: seed.providerServiceId },
    ]);
    expect((await tryAsUser(db, IDS.customer, publicSelect, [IDS.provider])).rows).toEqual([
      { id: seed.providerServiceId },
    ]);
    // The columns the public card and booking screens read still work for guests.
    const card = await asAnonRows(
      `SELECT id, provider_id, service_id, status, price_override, online_price_override, preparation_notes
         FROM public.provider_services WHERE provider_id = $1`,
      [IDS.provider],
    );
    expect(card.ok).toBe(true);
    const privateCols = await asAnonRows(
      `SELECT price_change_reason FROM public.provider_services WHERE provider_id = $1`,
      [IDS.provider],
    );
    expect(privateCols.ok).toBe(false);
    expect(privateCols.error).toMatch(/permission denied/);

    // A pending row of an approved provider stays private.
    await db.query(`UPDATE public.provider_services SET status = 'pending' WHERE id = $1`, [
      seed.providerServiceId,
    ]);
    expect((await asAnonRows(publicSelect, [IDS.provider])).rows).toEqual([]);
  });

  it("refuses an online price where online lessons are closed (#685)", async () => {
    await seedDraftProvider(db);
    await approveProvider();
    const ids = await one<{
      service: string;
      subject: string;
      curriculum: string;
      level: string;
      price: number;
      category: string;
    }>(
      `SELECT s.id AS service, s.category_id AS category,
              (SELECT id FROM public.teaching_subjects WHERE code = 'lang_english') AS subject,
              (SELECT id FROM public.teaching_curricula WHERE code = 'na') AS curriculum,
              (SELECT id FROM public.teaching_levels WHERE code = 'skill_beginner') AS level,
              COALESCE(s.minimum_price, s.base_price)::int AS price
         FROM public.services s WHERE s.slug = 'language-learning'`,
    );
    const cap = await one<{ id: string }>(
      `INSERT INTO public.provider_teaching_capabilities
         (provider_id, service_id, subject_id, curriculum_id, level_id, session_duration_min,
          session_price, status)
       VALUES ($1, $2, $3, $4, $5, 60, $6, 'approved') RETURNING id`,
      [IDS.provider, ids.service, ids.subject, ids.curriculum, ids.level, ids.price],
    );
    const setPrice = () =>
      tryAsUser(
        db,
        IDS.providerUser,
        `SELECT public.provider_update_teaching_online_session_price($1, $2)`,
        [cap.id, ids.price],
      );
    expect((await setPrice()).ok).toBe(true);

    // Same subject once its section is at home only (like music).
    await db.query(`UPDATE public.categories SET online_allowed = false WHERE id = $1`, [
      ids.category,
    ]);
    const refused = await setPrice();
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/TEACHING_ONLINE_NOT_ALLOWED/);
    // Clearing the online price is still allowed.
    const cleared = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_update_teaching_online_session_price($1, NULL)`,
      [cap.id],
    );
    expect(cleared.ok).toBe(true);
  });
});
