import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  asServiceRole,
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
} from "./booking-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

/**
 * bookings.online_participant_minutes — count from lesson start (#1047).
 */
const MIGRATION = "20261229120000_stored_online_participant_minutes_from_lesson_start.sql";
const LESSON_START = "2026-11-25T16:30:00+00";
const LESSON_END = "2026-11-25T17:30:00+00";

let db: PGlite;
let oldResolveDef: string;
let newResolveDef: string;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  const rows = await queryRows<{ def: string }>(
    db,
    `SELECT pg_get_functiondef(oid) AS def
     FROM pg_proc WHERE proname = 'resolve_online_session_bookings'`,
  );
  newResolveDef = rows[0]!.def;
  oldResolveDef = newResolveDef.replace(
    "- GREATEST(se.joined_at, v_booking.start_at)",
    "- se.joined_at",
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function installResolve(def: string) {
  await db.exec(def);
}

async function makeOnlinePast(bookingId: string) {
  await db.exec(`
    ALTER TABLE public.bookings DISABLE TRIGGER trg_lock_booking_service_mode;
    UPDATE public.bookings
    SET service_mode = 'online',
        start_at = timestamptz '${LESSON_START}',
        end_at = timestamptz '${LESSON_END}',
        online_session_outcome = NULL,
        online_participant_minutes = NULL,
        price_total = 200,
        price_provider_net = 160
    WHERE id = '${bookingId}';
    ALTER TABLE public.bookings ENABLE TRIGGER trg_lock_booking_service_mode;
  `);
}

async function pastOnlineBooking() {
  const { bookingId } = await seedLifecycleBooking(db, { status: "confirmed" });
  await makeOnlinePast(bookingId);
  return bookingId;
}

async function insertSpan(
  bookingId: string,
  participant: "customer" | "provider",
  joinedMin: number,
  leftMin: number | null,
  source: "webhook" | "poll" = "webhook",
) {
  const leftSql =
    leftMin === null
      ? "NULL"
      : `timestamptz '${LESSON_START}' + (${leftMin} * interval '1 minute')`;
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.session_events (booking_id, participant, joined_at, left_at, source)
       VALUES ($1, $2, timestamptz '${LESSON_START}' + ($3::int * interval '1 minute'), ${leftSql}, $4)`,
      [bookingId, participant, joinedMin, source],
    ),
  );
}

async function resolveSessions() {
  await asServiceRole(db, () =>
    queryRows(db, "SELECT public.resolve_online_session_bookings()::int AS n"),
  );
}

async function participantMinutes(bookingId: string) {
  const rows = await queryRows<{ minutes: number | null }>(
    db,
    `SELECT online_participant_minutes AS minutes FROM public.bookings WHERE id = $1`,
    [bookingId],
  );
  return rows[0]?.minutes ?? null;
}

async function seedPaymobCaptured(bookingId: string) {
  await asServiceRole(db, () =>
    db.exec(`UPDATE public.payment_methods SET is_active = true WHERE code = 'paymob'`),
  );
  const method = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.payment_methods WHERE code = 'paymob' LIMIT 1",
  );
  const paymobId = randomUUID();
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO public.payments (
         id, booking_id, customer_id, amount, status, payment_method_id,
         payment_method_type, payment_method_code, method, currency, metadata
       )
       SELECT $1, b.id, b.customer_id, b.price_total, 'pending', $3, 'online', 'paymob', 'paymob', 'EGP', '{}'::jsonb
       FROM public.bookings b WHERE b.id = $2`,
      [paymobId, bookingId, method[0]!.id],
    ),
  );
  await asServiceRole(db, () =>
    db.exec(`
      SELECT set_config('app.ledger_internal_capture', 'on', true);
      UPDATE public.payments SET status = 'captured', captured_at = now() WHERE id = '${paymobId}';
    `),
  );
  return paymobId;
}

type SettlementSnapshot = {
  outcome: string | null;
  status: string;
  party: string | null;
  refundCount: number;
  refundSum: number;
  feeCount: number;
  feeSum: number;
  tutorShareCount: number;
  tutorShareSum: number;
  paymentStatus: string | null;
};

async function settlementSnapshot(
  bookingId: string,
  paymobId?: string,
): Promise<SettlementSnapshot> {
  const row = await queryRows<{ outcome: string | null; status: string; party: string | null }>(
    db,
    `SELECT online_session_outcome AS outcome, status::text AS status, no_show_party AS party
     FROM public.bookings WHERE id = $1`,
    [bookingId],
  );
  const refund = await queryRows<{ n: string; s: string }>(
    db,
    `SELECT count(*)::text AS n, COALESCE(sum(amount), 0)::text AS s
     FROM public.customer_wallet_entries
     WHERE booking_id = $1 AND reason = 'online_no_show_refund'`,
    [bookingId],
  );
  const fee = await queryRows<{ n: string; s: string }>(
    db,
    `SELECT count(*)::text AS n, COALESCE(sum(amount), 0)::text AS s
     FROM public.provider_ledger_entries
     WHERE booking_id = $1 AND kind = 'cancellation_fee_provider_share'`,
    [bookingId],
  );
  const share = await queryRows<{ n: string; s: string }>(
    db,
    `SELECT count(*)::text AS n, COALESCE(sum(amount), 0)::text AS s
     FROM public.provider_ledger_entries
     WHERE booking_id = $1 AND kind = 'online_provider_share'`,
    [bookingId],
  );
  const pay = paymobId
    ? await queryRows<{ status: string }>(
        db,
        "SELECT status::text AS status FROM public.payments WHERE id = $1",
        [paymobId],
      )
    : [];
  return {
    outcome: row[0]?.outcome ?? null,
    status: row[0]?.status ?? "",
    party: row[0]?.party ?? null,
    refundCount: Number(refund[0]?.n ?? 0),
    refundSum: Number(refund[0]?.s ?? 0),
    feeCount: Number(fee[0]?.n ?? 0),
    feeSum: Number(fee[0]?.s ?? 0),
    tutorShareCount: Number(share[0]?.n ?? 0),
    tutorShareSum: Number(share[0]?.s ?? 0),
    paymentStatus: pay[0]?.status ?? null,
  };
}

async function applyMigration() {
  await db.exec(sanitizeMigrationForPglite(readMigrationFile(MIGRATION)));
}

describe("resolve outcome and money unchanged (#1047)", () => {
  const scenarios: Array<{
    name: string;
    setup: (bookingId: string) => Promise<string | undefined>;
  }> = [
    {
      name: "complete",
      setup: async (id) => {
        await insertSpan(id, "customer", -10, 60);
        await insertSpan(id, "provider", -10, 60);
        return undefined;
      },
    },
    {
      name: "customer_absent",
      setup: async (id) => {
        const paymobId = await seedPaymobCaptured(id);
        await insertSpan(id, "provider", 0, 60);
        return paymobId;
      },
    },
    {
      name: "provider_absent",
      setup: async (id) => {
        const paymobId = await seedPaymobCaptured(id);
        await insertSpan(id, "customer", 0, 60);
        return paymobId;
      },
    },
    {
      name: "both_absent",
      setup: async (id) => {
        const paymobId = await seedPaymobCaptured(id);
        await asServiceRole(db, () =>
          db.query(
            `INSERT INTO public.session_events (booking_id, participant, joined_at, left_at, source)
             SELECT id, 'customer', start_at, start_at, 'webhook' FROM public.bookings WHERE id = $1`,
            [id],
          ),
        );
        return paymobId;
      },
    },
    {
      name: "low_overlap",
      setup: async (id) => {
        await insertSpan(id, "customer", -10, 20);
        await insertSpan(id, "provider", -10, 20);
        return undefined;
      },
    },
    {
      name: "no_events",
      setup: async () => undefined,
    },
  ];

  it.each(scenarios)("$name matches old and new resolver", async ({ setup }) => {
    const bookingOld = await pastOnlineBooking();
    const paymobOld = await setup(bookingOld);
    await installResolve(oldResolveDef);
    await resolveSessions();
    const oldSnap = await settlementSnapshot(bookingOld, paymobOld);

    const bookingNew = await pastOnlineBooking();
    const paymobNew = await setup(bookingNew);
    await installResolve(newResolveDef);
    await resolveSessions();
    const newSnap = await settlementSnapshot(bookingNew, paymobNew);

    expect(newSnap).toEqual(oldSnap);
  });
});

describe("stored online_participant_minutes from lesson start", () => {
  beforeAll(async () => {
    await applyMigration();
  });

  it("joined early and stayed: minutes count from lesson start only", async () => {
    const bookingId = await pastOnlineBooking();
    await insertSpan(bookingId, "customer", -10, 60);
    await insertSpan(bookingId, "provider", -10, 60);
    await resolveSessions();
    expect(await participantMinutes(bookingId)).toBe(120);
  });

  it("joined and left before start: counts zero", async () => {
    const bookingId = await pastOnlineBooking();
    await insertSpan(bookingId, "customer", -10, -1);
    await insertSpan(bookingId, "provider", -5, -2);
    await resolveSessions();
    expect(await participantMinutes(bookingId)).toBe(0);
  });

  it("open left_at: counts through lesson end", async () => {
    const bookingId = await pastOnlineBooking();
    await insertSpan(bookingId, "customer", 0, null);
    await insertSpan(bookingId, "provider", 0, null);
    await resolveSessions();
    expect(await participantMinutes(bookingId)).toBe(120);
  });

  it("two visits by the same person: both summed from lesson start", async () => {
    const bookingId = await pastOnlineBooking();
    await insertSpan(bookingId, "customer", -10, 30);
    await insertSpan(bookingId, "customer", 32, 62);
    await resolveSessions();
    expect(await participantMinutes(bookingId)).toBe(60);
  });
});

describe("migration (#1047)", () => {
  it("is idempotent and keeps service_role grants", async () => {
    const attrs = () =>
      queryRows<{ owner: string; acl: string; md5: string }>(
        db,
        `SELECT proowner::regrole::text AS owner, proacl::text AS acl, md5(prosrc) AS md5
         FROM pg_proc WHERE oid = 'public.resolve_online_session_bookings()'::regprocedure`,
      );
    const before = await attrs();
    await applyMigration();
    await applyMigration();
    expect(await attrs()).toEqual(before);
    expect(before[0]?.owner).toBe("postgres");
    expect(before[0]?.acl).toContain("service_role");
    expect(before[0]?.acl).not.toContain("authenticated");
    expect(before[0]?.md5).toBe("28c7b5f2e6782f3bb87be8ef760e42b7");
  });

  it("changes only the participant-minute duration expression", () => {
    const oldLines = oldResolveDef.split("\n");
    const newLines = newResolveDef.split("\n");
    const maxLen = Math.max(oldLines.length, newLines.length);
    const diff: string[] = [];
    for (let i = 0; i < maxLen; i++) {
      if (oldLines[i] !== newLines[i])
        diff.push(`@${i + 1}: ${oldLines[i] ?? ""} -> ${newLines[i] ?? ""}`);
    }
    expect(diff).toHaveLength(1);
    expect(diff[0]).toContain("- se.joined_at");
    expect(diff[0]).toContain("GREATEST(se.joined_at, v_booking.start_at)");
  });
});
