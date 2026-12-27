import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";

/** Fixed Production expectations (#1027); tests seed to match unless overridden. */
export const CLEANUP_EXPECTED = {
  accounts: 12,
  notificationsDelete: 57,
  providerReferencesDelete: 3,
  onboardingScrub: 2,
  profilesDob: 1,
  profilesGovernorate: 1,
  auditInScope: 207,
  auditScrub: 67,
  auditProviders: 45,
  auditEducation: 2,
  auditCertificates: 3,
  auditWork: 2,
  auditBookings: 8,
  auditCancellations: 4,
  auditReviews: 3,
} as const;

export const CLEANUP_MIGRATION =
  "20261228170000_cleanup_deleted_accounts_before_complete_deletion.sql";

export const DELETED_BEFORE_CUTOFF = "2026-12-20T00:00:00.000Z";
export const DELETED_AFTER_CUTOFF = "2026-12-25T00:00:00.000Z";
const PII = "PII-DELETED-CLEANUP";

/** Fixed system copy; must survive scrub (bookings entity keys are notes-only). */
export const BOOKING_SYSTEM_CANCELLATION_REASON = "انتهت صلاحية الحجز تلقائيا ولم يعد الحجز نشطا";
export const BOOKING_SYSTEM_AUDIT_REASON = "انتهت صلاحية الحجز";

export const GHOST_BOOKING_SCRUB_IDS = [
  "00007000-0000-4000-8000-000000000001",
  "00007000-0000-4000-8000-000000000002",
  "00007000-0000-4000-8000-000000000003",
  "00007000-0000-4000-8000-000000000004",
  "00007000-0000-4000-8000-000000000005",
] as const;

/** In audit only (no public.bookings row); ties a cancellation row into scope. */
export const GHOST_BOOKING_CANCELLATION_ONLY = "00007000-0000-4000-8000-000000000099";

export const IDS = {
  active: "00003000-0000-4000-8000-000000000001",
  deletedAfter: "00004000-0000-4000-8000-000000000001",
  activeProvider: "00003000-0000-4000-8000-000000000002",
  moneyBooking: "00005000-0000-4000-8000-000000000001",
  moneyPayment: "00005000-0000-4000-8000-000000000002",
};

export function targetUserId(index: number): string {
  return `00001000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

export function targetProviderId(index: number): string {
  return `00002000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

export function readCleanupMigration(): string {
  return readFileSync(
    path.resolve(process.cwd(), "supabase/migrations", CLEANUP_MIGRATION),
    "utf8",
  );
}

export async function createCleanupTestDb(): Promise<PGlite> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(`
    DO $$ BEGIN
      CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
    END $$;

    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY,
      full_name text,
      date_of_birth date,
      governorate text,
      deleted_at timestamptz
    );

    CREATE TABLE public.providers (
      id uuid PRIMARY KEY,
      profile_id uuid NOT NULL REFERENCES public.profiles(id)
    );

    CREATE TABLE public.notifications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES public.profiles(id)
    );

    CREATE TABLE public.provider_references (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider_id uuid NOT NULL REFERENCES public.providers(id)
    );

    CREATE TABLE public.provider_onboarding_details (
      provider_id uuid PRIMARY KEY REFERENCES public.providers(id),
      date_of_birth date,
      gender text,
      governorate text,
      area text,
      full_address text,
      previous_work text
    );

    CREATE TABLE public.bookings (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES public.profiles(id)
    );

    CREATE TABLE public.payments (
      id uuid PRIMARY KEY,
      booking_id uuid NOT NULL REFERENCES public.bookings(id),
      amount numeric NOT NULL
    );

    CREATE TABLE public.audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      actor_id uuid,
      action text NOT NULL,
      entity text NOT NULL,
      entity_id uuid,
      booking_id uuid,
      reason text,
      created_at timestamptz NOT NULL DEFAULT now(),
      old_values jsonb,
      new_values jsonb,
      diff jsonb
    );

    CREATE OR REPLACE FUNCTION public.tg_block_audit_log_mutation()
    RETURNS TRIGGER LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'Audit log records are immutable.' USING ERRCODE = '42501';
    END;
    $$;

    CREATE TRIGGER trg_audit_logs_immutable BEFORE UPDATE OR DELETE ON public.audit_logs
      FOR EACH ROW EXECUTE FUNCTION public.tg_block_audit_log_mutation();
  `);
  return db;
}

type SeedOptions = {
  targetAccountCount?: number;
  notificationCount?: number;
};

/** Seeds CLEANUP_EXPECTED counts unless options override (for failure tests). */
export async function seedCleanupFixture(db: PGlite, options: SeedOptions = {}) {
  const accounts = options.targetAccountCount ?? CLEANUP_EXPECTED.accounts;
  const notificationCount = options.notificationCount ?? CLEANUP_EXPECTED.notificationsDelete;

  const userSql: string[] = [];
  for (let i = 1; i <= accounts; i++) {
    const id = targetUserId(i);
    if (i === 1) {
      userSql.push(
        `INSERT INTO public.profiles (id, full_name, deleted_at, date_of_birth) VALUES ('${id}', 'd', '${DELETED_BEFORE_CUTOFF}', '1990-01-01');`,
      );
    } else if (i === 2) {
      userSql.push(
        `INSERT INTO public.profiles (id, full_name, deleted_at, governorate) VALUES ('${id}', 'd', '${DELETED_BEFORE_CUTOFF}', 'Cairo');`,
      );
    } else {
      userSql.push(
        `INSERT INTO public.profiles (id, full_name, deleted_at) VALUES ('${id}', 'd', '${DELETED_BEFORE_CUTOFF}');`,
      );
    }
  }
  await db.exec(userSql.join("\n"));

  await db.exec(`
    INSERT INTO public.profiles (id, full_name, deleted_at, governorate) VALUES
      ('${IDS.active}', 'active', NULL, '${PII}-ACTIVE-GOV'),
      ('${IDS.deletedAfter}', 'late', '${DELETED_AFTER_CUTOFF}', '${PII}-LATE-GOV');
  `);

  const providerSql: string[] = [];
  for (let i = 1; i <= 8; i++) {
    providerSql.push(
      `INSERT INTO public.providers (id, profile_id) VALUES ('${targetProviderId(i)}', '${targetUserId(i)}');`,
    );
  }
  providerSql.push(
    `INSERT INTO public.providers (id, profile_id) VALUES ('${IDS.activeProvider}', '${IDS.active}');`,
  );
  await db.exec(providerSql.join("\n"));

  const notifSql: string[] = [
    `INSERT INTO public.notifications (user_id) VALUES ('${IDS.active}');`,
    `INSERT INTO public.notifications (user_id) VALUES ('${IDS.deletedAfter}');`,
  ];
  let notifLeft = notificationCount;
  for (let i = 1; i <= accounts && notifLeft > 0; i++) {
    const perUser = i < accounts ? 5 : notifLeft;
    const n = Math.min(perUser, notifLeft);
    for (let j = 0; j < n; j++) {
      notifSql.push(`INSERT INTO public.notifications (user_id) VALUES ('${targetUserId(i)}');`);
    }
    notifLeft -= n;
  }
  await db.exec(notifSql.join("\n"));

  await db.exec(`
    INSERT INTO public.provider_references (provider_id) VALUES
      ('${targetProviderId(1)}'), ('${targetProviderId(2)}'), ('${targetProviderId(3)}');
    INSERT INTO public.provider_onboarding_details (provider_id, governorate, area) VALUES
      ('${targetProviderId(4)}', 'Giza', 'Dokki'),
      ('${targetProviderId(5)}', 'Cairo', 'Nasr City');
    INSERT INTO public.provider_onboarding_details (provider_id) VALUES
      ('${targetProviderId(6)}'), ('${targetProviderId(7)}'), ('${targetProviderId(8)}');
  `);

  const bookingIds: string[] = [];
  for (let i = 3; i <= 6; i++) {
    const bid = `00006000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    bookingIds.push(bid);
    await db.exec(
      `INSERT INTO public.bookings (id, customer_id) VALUES ('${bid}', '${targetUserId(i)}');`,
    );
  }

  await db.exec(`
    INSERT INTO public.bookings (id, customer_id) VALUES ('${IDS.moneyBooking}', '${targetUserId(3)}');
    INSERT INTO public.payments (id, booking_id, amount) VALUES ('${IDS.moneyPayment}', '${IDS.moneyBooking}', 250.50);
  `);

  const auditSql: string[] = [];
  const esc = (v: string) => v.replace(/'/g, "''");
  const jsonbSql = (value: Record<string, unknown> | null) => {
    if (value === null) return "NULL";
    return `'${esc(JSON.stringify(value))}'::jsonb`;
  };
  const pushAudit = (
    entity: string,
    entityId: string,
    actorId: string | null,
    payload: {
      old: Record<string, unknown> | null;
      new: Record<string, unknown> | null;
      diff: Record<string, unknown> | null;
    },
    reason: string | null = null,
    action: string = "UPDATE",
  ) => {
    auditSql.push(
      `INSERT INTO public.audit_logs (entity, entity_id, actor_id, action, old_values, new_values, diff, reason) VALUES (
        '${entity}', '${entityId}', ${actorId ? `'${actorId}'` : "NULL"}, '${action}',
        ${jsonbSql(payload.old)},
        ${jsonbSql(payload.new)},
        ${jsonbSql(payload.diff)},
        ${reason ? `'${esc(reason)}'` : "NULL"}
      );`,
    );
  };

  for (let i = 1; i <= CLEANUP_EXPECTED.auditProviders; i++) {
    const pid = targetProviderId((i % 8) + 1);
    const actor = targetUserId((i % accounts) + 1);
    if (i <= 10) {
      pushAudit(
        "providers",
        pid,
        actor,
        {
          old: null,
          new: {
            bio_ar: `${PII}-prov-${i}`,
            onboarding_status: "APPROVED",
          },
          diff: null,
        },
        `reason-${PII}-${i}`,
        "INSERT",
      );
    } else {
      pushAudit(
        "providers",
        pid,
        actor,
        {
          old: {
            bio_ar: `${PII}-prov-${i}`,
            city: "X",
            onboarding_status: "APPROVED",
          },
          new: {
            bio_en: `${PII}-prov-en-${i}`,
            years_experience: 3,
            onboarding_status: "APPROVED",
          },
          diff: { bio_en: `${PII}-prov-en-${i}` },
        },
        `reason-${PII}-${i}`,
      );
    }
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditEducation; i++) {
    pushAudit(
      "provider_education",
      randomUUID(),
      null,
      {
        old: null,
        new: {
          provider_id: targetProviderId(i + 1),
          institution: `${PII}-edu-${i}`,
          record_status: "active",
        },
        diff: null,
      },
      null,
      "INSERT",
    );
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditCertificates; i++) {
    pushAudit(
      "provider_certificates",
      randomUUID(),
      null,
      {
        old: null,
        new: {
          provider_id: targetProviderId(i + 2),
          title: `${PII}-cert-${i}`,
          file_path: `/x/${i}`,
          verification_status: "pending",
        },
        diff: null,
      },
      null,
      "INSERT",
    );
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditWork; i++) {
    pushAudit(
      "provider_work_experience",
      randomUUID(),
      null,
      {
        old: null,
        new: {
          provider_id: targetProviderId(i + 3),
          place: `${PII}-work-${i}`,
          role_title: "Nanny",
          sort_order: i,
        },
        diff: null,
      },
      null,
      "INSERT",
    );
  }

  const bookingRowsLinkedToTable = 3;
  for (let i = 1; i <= bookingRowsLinkedToTable; i++) {
    const insertStyle = i === 1;
    pushAudit(
      "bookings",
      bookingIds[i % bookingIds.length]!,
      targetUserId(3),
      insertStyle
        ? {
            old: null,
            new: {
              notes: `${PII}-booking-${i}`,
              customer_id: targetUserId(3),
              status: "cancelled",
            },
            diff: null,
          }
        : {
            old: {
              notes: `${PII}-booking-${i}`,
              customer_id: targetUserId(3),
              status: "confirmed",
            },
            new: {
              notes: `${PII}-booking-${i}`,
              customer_id: targetUserId(3),
              status: "cancelled",
            },
            diff: { status: "cancelled" },
          },
      null,
      insertStyle ? "INSERT" : "UPDATE",
    );
  }

  for (let i = 0; i < GHOST_BOOKING_SCRUB_IDS.length; i++) {
    const ghostId = GHOST_BOOKING_SCRUB_IDS[i]!;
    pushAudit(
      "bookings",
      ghostId,
      null,
      {
        old: null,
        new: {
          customer_id: targetUserId(6),
          notes: `${PII}-server-booking-${i + 1}`,
          status: "expired",
        },
        diff: null,
      },
      null,
      "INSERT",
    );
  }

  const bookingPreserveRows = 14;
  for (let i = 0; i < bookingPreserveRows; i++) {
    pushAudit(
      "bookings",
      `00008000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      null,
      {
        old: null,
        new: {
          customer_id: targetUserId((i % accounts) + 1),
          cancellation_reason: BOOKING_SYSTEM_CANCELLATION_REASON,
          status: "cancelled",
        },
        diff: null,
      },
      BOOKING_SYSTEM_AUDIT_REASON,
      "INSERT",
    );
  }

  pushAudit(
    "bookings",
    GHOST_BOOKING_CANCELLATION_ONLY,
    null,
    {
      old: null,
      new: { customer_id: targetUserId(7), status: "cancelled" },
      diff: null,
    },
    null,
    "INSERT",
  );

  for (let i = 1; i <= CLEANUP_EXPECTED.auditCancellations; i++) {
    const bookingRef =
      i === CLEANUP_EXPECTED.auditCancellations
        ? GHOST_BOOKING_CANCELLATION_ONLY
        : bookingIds[i % bookingIds.length];
    pushAudit(
      "booking_cancellations",
      randomUUID(),
      i === CLEANUP_EXPECTED.auditCancellations ? null : targetUserId(4),
      {
        old: null,
        new: {
          booking_id: bookingRef,
          note: `${PII}-cancel-${i}`,
          cancelled_by: "customer",
        },
        diff: null,
      },
      null,
      "INSERT",
    );
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditReviews; i++) {
    pushAudit(
      "reviews",
      randomUUID(),
      targetUserId(5),
      {
        old: null,
        new: { comment: `${PII}-review-${i}`, rating: 5 },
        diff: null,
      },
      null,
      "INSERT",
    );
  }

  pushAudit(
    "payments",
    IDS.moneyPayment,
    targetUserId(3),
    {
      old: { amount: 200, note: "KEEP-MONEY-1" },
      new: { amount: 250.5, note: "KEEP-MONEY-1" },
      diff: { amount: 250.5 },
    },
    null,
  );

  pushAudit(
    "profiles",
    IDS.active,
    IDS.active,
    {
      old: null,
      new: { governorate: `${PII}-ACTIVE-GOV`, full_name: "active" },
      diff: null,
    },
    null,
    "INSERT",
  );
  pushAudit(
    "profiles",
    IDS.deletedAfter,
    IDS.deletedAfter,
    {
      old: null,
      new: { governorate: `${PII}-LATE-GOV`, full_name: "late" },
      diff: null,
    },
    null,
    "INSERT",
  );

  const filler =
    CLEANUP_EXPECTED.auditInScope - CLEANUP_EXPECTED.auditScrub - 1 - bookingPreserveRows - 1;
  for (let i = 0; i < filler; i++) {
    const uid = targetUserId((i % accounts) + 1);
    pushAudit(
      "profiles",
      uid,
      uid,
      {
        old: null,
        new: { full_name: "Deleted user", avatar_url: `avatar-${i}` },
        diff: null,
      },
      null,
      "INSERT",
    );
  }

  await db.exec(auditSql.join("\n"));
}

export type AuditLogRow = {
  id: string;
  actor_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  booking_id: string | null;
  reason: string | null;
  created_at: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  diff: Record<string, unknown> | null;
};

const AUDIT_SCRUB_KEYS: Record<string, readonly string[]> = {
  providers: [
    "bio_ar",
    "bio_en",
    "city",
    "governorate",
    "years_experience",
    "review_reason_public",
  ],
  provider_education: ["institution", "field_of_study", "degree", "start_year", "end_year"],
  provider_certificates: ["title", "issuer", "issued_year", "file_path"],
  provider_work_experience: ["place", "role_title", "start_year", "end_year"],
  bookings: ["notes"],
  booking_cancellations: ["note"],
  reviews: ["comment"],
};

function jsonKeyHasValue(json: Record<string, unknown> | null, key: string): boolean {
  if (json === null || !(key in json)) return false;
  const v = json[key];
  if (typeof v === "string") return v.trim() !== "";
  if (v === null || v === undefined) return false;
  return true;
}

export function auditRowNeedsScrub(row: AuditLogRow): boolean {
  const keys = AUDIT_SCRUB_KEYS[row.entity];
  if (!keys) return false;
  if (row.entity === "providers" && row.reason !== null && row.reason.trim() !== "") {
    return true;
  }
  return keys.some(
    (k) =>
      jsonKeyHasValue(row.old_values, k) ||
      jsonKeyHasValue(row.new_values, k) ||
      jsonKeyHasValue(row.diff, k),
  );
}

export function scrubAuditJsonb(
  entity: string,
  json: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (json === null) return null;
  const keys = AUDIT_SCRUB_KEYS[entity];
  if (!keys) return json;
  const out = { ...json };
  for (const key of keys) delete out[key];
  return out;
}

export function expectedAuditRowAfter(row: AuditLogRow): AuditLogRow {
  if (!auditRowNeedsScrub(row)) return row;
  return {
    ...row,
    old_values: scrubAuditJsonb(row.entity, row.old_values),
    new_values: scrubAuditJsonb(row.entity, row.new_values),
    diff: scrubAuditJsonb(row.entity, row.diff),
    reason: row.entity === "providers" ? null : row.reason,
  };
}

export async function fetchAuditLogs(db: PGlite): Promise<AuditLogRow[]> {
  const rows = await db.query<{
    id: string;
    actor_id: string | null;
    action: string;
    entity: string;
    entity_id: string | null;
    booking_id: string | null;
    reason: string | null;
    created_at: string;
    old_values: Record<string, unknown> | null;
    new_values: Record<string, unknown> | null;
    diff: Record<string, unknown> | null;
  }>(
    `SELECT id, actor_id, action, entity, entity_id, booking_id, reason, created_at,
            old_values, new_values, diff
       FROM public.audit_logs
      ORDER BY id`,
  );
  return rows.rows;
}

export async function auditRowsWithMarker(db: PGlite, marker: string): Promise<number> {
  const rows = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM public.audit_logs WHERE to_jsonb(audit_logs)::text LIKE $1`,
    [`%${marker}%`],
  );
  return rows.rows[0]?.n ?? 0;
}

export async function snapshotMoneyAudit(db: PGlite): Promise<string> {
  const rows = await db.query<{ row: string }>(
    `SELECT to_jsonb(a.*)::text AS row FROM public.audit_logs a WHERE entity = 'payments' AND entity_id = $1`,
    [IDS.moneyPayment],
  );
  return rows.rows[0]?.row ?? "";
}
