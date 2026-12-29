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
const POLLER_MIGRATION = "20261126190000_online_presence_poller.sql";
const LESSON_START = "2026-11-25T16:30:00+00";
const LESSON_END = "2026-11-25T17:30:00+00";
const OLD_BODY_MD5 = "fad9c58fed396ca9dc1001bf0e4d9c24";
const NEW_BODY_MD5 = "28c7b5f2e6782f3bb87be8ef760e42b7";

let db: PGlite;
let oldResolveDef: string;
let newResolveDef: string;

function extractResolveOnlineSessionBookingsSql(migrationFile: string): string {
  const sql = readMigrationFile(migrationFile);
  const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.resolve_online_session_bookings()");
  if (start < 0) {
    throw new Error(`resolve_online_session_bookings() missing in ${migrationFile}`);
  }
  const grant =
    "GRANT EXECUTE ON FUNCTION public.resolve_online_session_bookings() TO service_role;";
  const grantPos = sql.indexOf(grant, start);
  if (grantPos < 0) {
    throw new Error(`GRANT for resolve_online_session_bookings() missing in ${migrationFile}`);
  }
  return sql.slice(start, grantPos + grant.length);
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  const installed = await queryRows<{ def: string }>(
    db,
    `SELECT pg_get_functiondef(oid) AS def
     FROM pg_proc WHERE proname = 'resolve_online_session_bookings'`,
  );
  newResolveDef = installed[0]!.def;
  oldResolveDef = extractResolveOnlineSessionBookingsSql(POLLER_MIGRATION);
  await installResolve(oldResolveDef);
  const oldMd5 = await resolveBodyMd5();
  expect(oldMd5).toBe(OLD_BODY_MD5);
  await installResolve(newResolveDef);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function installResolve(def: string) {
  await db.exec(sanitizeMigrationForPglite(def));
}

async function resolveBodyMd5() {
  const rows = await queryRows<{ md5: string }>(
    db,
    `SELECT md5(prosrc) AS md5
     FROM pg_proc WHERE oid = 'public.resolve_online_session_bookings()'::regprocedure`,
  );
  return rows[0]!.md5;
}

async function resolveProcAttrs() {
  const rows = await queryRows<{ owner: string; acl: string; md5: string }>(
    db,
    `SELECT proowner::regrole::text AS owner, proacl::text AS acl, md5(prosrc) AS md5
     FROM pg_proc WHERE oid = 'public.resolve_online_session_bookings()'::regprocedure`,
  );
  return rows[0]!;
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
        status = 'confirmed',
        no_show_party = NULL,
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

async function fundedTotal(paymobId: string): Promise<number> {
  const rows = await queryRows<{ f: string }>(
    db,
    `SELECT public.payment_checkout_funded_total(p)::text AS f FROM public.payments p WHERE id = $1`,
    [paymobId],
  );
  return Number(rows[0]!.f);
}

async function onlineCancellationFee(): Promise<number> {
  const rows = await queryRows<{ f: string }>(
    db,
    `SELECT public.cancellation_fee_for_total(200, 'online')::text AS f`,
  );
  return Number(rows[0]!.f);
}

type WalletRow = { reason: string; amount: number };
type LedgerRow = { kind: string; amount: number };

async function allWalletRows(bookingId: string): Promise<WalletRow[]> {
  const rows = await queryRows<{ reason: string; amount: string }>(
    db,
    `SELECT reason, amount::text AS amount
     FROM public.customer_wallet_entries
     WHERE booking_id = $1
     ORDER BY reason, amount`,
    [bookingId],
  );
  return rows.map((r) => ({ reason: r.reason, amount: Number(r.amount) }));
}

async function allLedgerRows(bookingId: string): Promise<LedgerRow[]> {
  const rows = await queryRows<{ kind: string; amount: string }>(
    db,
    `SELECT kind, amount::text AS amount
     FROM public.provider_ledger_entries
     WHERE booking_id = $1
     ORDER BY kind, amount`,
    [bookingId],
  );
  return rows.map((r) => ({ kind: r.kind, amount: Number(r.amount) }));
}

async function adminReviewCount(bookingId: string): Promise<number> {
  const rows = await queryRows<{ n: string }>(
    db,
    `SELECT count(*)::text AS n FROM public.online_session_admin_reviews WHERE booking_id = $1`,
    [bookingId],
  );
  return Number(rows[0]!.n);
}

async function notificationCount(bookingId: string): Promise<number> {
  const rows = await queryRows<{ n: string }>(
    db,
    `SELECT count(*)::text AS n FROM public.notifications WHERE booking_id = $1`,
    [bookingId],
  );
  return Number(rows[0]!.n);
}

type SettlementSnapshot = {
  outcome: string | null;
  status: string;
  party: string | null;
  refundSum: number;
  feeSum: number;
  paymentStatus: string | null;
  wallet: WalletRow[];
  ledger: LedgerRow[];
  adminReviews: number;
  notifications: number;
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
  const wallet = await allWalletRows(bookingId);
  const ledger = await allLedgerRows(bookingId);
  const refundSum = wallet
    .filter((w) => w.reason === "online_no_show_refund")
    .reduce((s, w) => s + w.amount, 0);
  const feeSum = ledger
    .filter((l) => l.kind === "cancellation_fee_provider_share")
    .reduce((s, l) => s + l.amount, 0);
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
    refundSum,
    feeSum,
    paymentStatus: pay[0]?.status ?? null,
    wallet,
    ledger,
    adminReviews: await adminReviewCount(bookingId),
    notifications: await notificationCount(bookingId),
  };
}

async function applyMigration() {
  await db.exec(sanitizeMigrationForPglite(readMigrationFile(MIGRATION)));
}

async function runWithResolver(
  def: string,
  setup: (bookingId: string) => Promise<string | undefined>,
): Promise<SettlementSnapshot & { bookingId: string; paymobId?: string }> {
  await installResolve(def);
  const bookingId = await pastOnlineBooking();
  const paymobId = await setup(bookingId);
  await resolveSessions();
  const snap = await settlementSnapshot(bookingId, paymobId);
  return { bookingId, paymobId, ...snap };
}

function assertSnapshotMatches(
  label: string,
  snap: SettlementSnapshot,
  expected: {
    outcome: string;
    status: string;
    party?: string | null;
    refundSum: number;
    feeSum: number;
    paymentStatus?: string | null;
    adminReviews: number;
  },
) {
  expect(snap.outcome, `${label} outcome`).toBe(expected.outcome);
  expect(snap.status, `${label} status`).toBe(expected.status);
  if (expected.party !== undefined) {
    expect(snap.party, `${label} party`).toBe(expected.party);
  }
  expect(snap.refundSum, `${label} refund`).toBeCloseTo(expected.refundSum, 2);
  expect(snap.feeSum, `${label} fee`).toBeCloseTo(expected.feeSum, 2);
  if (expected.paymentStatus !== undefined) {
    expect(snap.paymentStatus, `${label} payment`).toBe(expected.paymentStatus);
  }
  expect(snap.adminReviews, `${label} admin reviews`).toBe(expected.adminReviews);
}

describe("resolve outcome and money unchanged (#1047)", () => {
  let funded: number;
  let customerAbsentFee: number;
  let customerAbsentRefund: number;

  beforeAll(async () => {
    const bookingId = await pastOnlineBooking();
    const paymobId = await seedPaymobCaptured(bookingId);
    funded = await fundedTotal(paymobId);
    const feeCap = await onlineCancellationFee();
    customerAbsentFee = Math.min(feeCap, funded);
    customerAbsentRefund = funded - customerAbsentFee;
    expect(funded).toBeGreaterThan(0);
    expect(customerAbsentFee).toBeGreaterThan(0);
    expect(customerAbsentRefund).toBeGreaterThan(0);
  });

  const scenarios = [
    {
      name: "complete",
      expectedOutcome: "complete",
      setup: async (id: string) => {
        const paymobId = await seedPaymobCaptured(id);
        await insertSpan(id, "customer", -10, 60);
        await insertSpan(id, "provider", -10, 60);
        return paymobId;
      },
      expected: () => ({
        outcome: "complete",
        status: "completed",
        refundSum: 0,
        feeSum: 0,
        paymentStatus: "captured",
        adminReviews: 0,
      }),
    },
    {
      name: "customer_absent",
      expectedOutcome: "customer_absent",
      setup: async (id: string) => {
        const paymobId = await seedPaymobCaptured(id);
        await insertSpan(id, "provider", 0, 60);
        return paymobId;
      },
      expected: () => ({
        outcome: "customer_absent",
        status: "no_show",
        party: "customer",
        refundSum: customerAbsentRefund,
        feeSum: customerAbsentFee,
        paymentStatus: "captured",
        adminReviews: 1,
      }),
    },
    {
      name: "provider_absent",
      expectedOutcome: "provider_absent",
      setup: async (id: string) => {
        const paymobId = await seedPaymobCaptured(id);
        await insertSpan(id, "customer", 0, 60);
        return paymobId;
      },
      expected: () => ({
        outcome: "provider_absent",
        status: "no_show",
        party: "provider",
        refundSum: funded,
        feeSum: 0,
        paymentStatus: "refunded",
        adminReviews: 1,
      }),
    },
    {
      name: "both_absent",
      expectedOutcome: "both_absent",
      setup: async (id: string) => {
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
      expected: () => ({
        outcome: "both_absent",
        status: "cancelled",
        refundSum: funded,
        feeSum: 0,
        paymentStatus: "refunded",
        adminReviews: 1,
      }),
    },
    {
      name: "admin_review_overlap",
      expectedOutcome: "admin_review_overlap",
      setup: async (id: string) => {
        await insertSpan(id, "customer", -10, 20);
        await insertSpan(id, "provider", -10, 20);
        return undefined;
      },
      expected: () => ({
        outcome: "admin_review_overlap",
        status: "confirmed",
        refundSum: 0,
        feeSum: 0,
        adminReviews: 1,
      }),
    },
    {
      name: "admin_review_no_events",
      expectedOutcome: "admin_review_no_events",
      setup: async () => undefined,
      expected: () => ({
        outcome: "admin_review_no_events",
        status: "confirmed",
        refundSum: 0,
        feeSum: 0,
        adminReviews: 1,
      }),
    },
  ] as const;

  it.each(scenarios)("$name: old and new match expected outcome and money", async (scenario) => {
    const exp = scenario.expected();
    const oldRun = await runWithResolver(oldResolveDef, scenario.setup);
    assertSnapshotMatches("old", oldRun, exp);

    const newRun = await runWithResolver(newResolveDef, scenario.setup);
    assertSnapshotMatches("new", newRun, exp);

    expect(newRun.outcome).toBe(oldRun.outcome);
    expect(newRun.status).toBe(oldRun.status);
    expect(newRun.party).toBe(oldRun.party);
    expect(newRun.refundSum).toBeCloseTo(oldRun.refundSum, 2);
    expect(newRun.feeSum).toBeCloseTo(oldRun.feeSum, 2);
    expect(newRun.paymentStatus).toBe(oldRun.paymentStatus);
    expect(newRun.wallet).toEqual(oldRun.wallet);
    expect(newRun.ledger).toEqual(oldRun.ledger);
    expect(newRun.adminReviews).toBe(oldRun.adminReviews);
    expect(newRun.notifications).toBe(oldRun.notifications);
  });
});

describe("stored online_participant_minutes from lesson start", () => {
  beforeAll(async () => {
    await installResolve(newResolveDef);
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
  it("changes only the participant-minute duration expression", async () => {
    await installResolve(newResolveDef);
    const newSrc = await queryRows<{ src: string }>(
      db,
      `SELECT prosrc AS src FROM pg_proc
       WHERE oid = 'public.resolve_online_session_bookings()'::regprocedure`,
    );
    await installResolve(oldResolveDef);
    const oldSrc = await queryRows<{ src: string }>(
      db,
      `SELECT prosrc AS src FROM pg_proc
       WHERE oid = 'public.resolve_online_session_bookings()'::regprocedure`,
    );
    const patchedNew = collapseWhitespace(
      newSrc[0]!.src.replace(
        /GREATEST\s*\(\s*se\.joined_at\s*,\s*v_booking\.start_at\s*\)/g,
        "se.joined_at",
      ),
    );
    expect(patchedNew).toBe(collapseWhitespace(oldSrc[0]!.src));
    await installResolve(newResolveDef);
  });

  it("keeps owner, grants, and MD5 across idempotent runs", async () => {
    await installResolve(oldResolveDef);
    expect(await resolveBodyMd5()).toBe(OLD_BODY_MD5);
    const beforeMigration = await resolveProcAttrs();
    expect(beforeMigration.owner).toBe("postgres");
    expect(beforeMigration.acl).toContain("service_role");
    expect(beforeMigration.acl).not.toContain("authenticated");

    await applyMigration();
    expect(await resolveBodyMd5()).toBe(NEW_BODY_MD5);
    const afterOnce = await resolveProcAttrs();
    expect(afterOnce.owner).toBe(beforeMigration.owner);
    expect(afterOnce.acl).toBe(beforeMigration.acl);

    await applyMigration();
    expect(await resolveBodyMd5()).toBe(NEW_BODY_MD5);
    expect(await resolveProcAttrs()).toEqual(afterOnce);
  });
});
