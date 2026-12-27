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
  auditInScope: 188,
  auditScrub: 62,
  auditProviders: 45,
  auditEducation: 2,
  auditCertificates: 3,
  auditWork: 2,
  auditBookings: 3,
  auditCancellations: 4,
  auditReviews: 3,
} as const;

export const CLEANUP_MIGRATION =
  "20261228170000_cleanup_deleted_accounts_before_complete_deletion.sql";

export const DELETED_BEFORE_CUTOFF = "2026-12-20T00:00:00.000Z";
export const DELETED_AFTER_CUTOFF = "2026-12-25T00:00:00.000Z";
const PII = "PII-DELETED-CLEANUP";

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
  const pushAudit = (
    entity: string,
    entityId: string,
    actorId: string | null,
    payload: {
      old?: Record<string, unknown>;
      new?: Record<string, unknown>;
      diff?: Record<string, unknown>;
    },
    reason: string | null = null,
  ) => {
    auditSql.push(
      `INSERT INTO public.audit_logs (entity, entity_id, actor_id, action, old_values, new_values, diff, reason) VALUES (
        '${entity}', '${entityId}', ${actorId ? `'${actorId}'` : "NULL"}, 'UPDATE',
        '${esc(JSON.stringify(payload.old ?? {}))}'::jsonb,
        '${esc(JSON.stringify(payload.new ?? {}))}'::jsonb,
        ${payload.diff ? `'${esc(JSON.stringify(payload.diff))}'::jsonb` : "NULL"},
        ${reason ? `'${esc(reason)}'` : "NULL"}
      );`,
    );
  };

  for (let i = 1; i <= CLEANUP_EXPECTED.auditProviders; i++) {
    const pid = targetProviderId((i % 8) + 1);
    pushAudit(
      "providers",
      pid,
      targetUserId((i % accounts) + 1),
      {
        old: { bio_ar: `${PII}-prov-${i}`, city: "X" },
        new: { bio_en: `${PII}-prov-en-${i}`, years_experience: 3 },
        diff: { bio_en: `${PII}-prov-en-${i}` },
      },
      `reason-${PII}-${i}`,
    );
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditEducation; i++) {
    pushAudit("provider_education", randomUUID(), null, {
      new: { provider_id: targetProviderId(i + 1), institution: `${PII}-edu-${i}` },
    });
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditCertificates; i++) {
    pushAudit("provider_certificates", randomUUID(), null, {
      new: {
        provider_id: targetProviderId(i + 2),
        title: `${PII}-cert-${i}`,
        file_path: `/x/${i}`,
      },
    });
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditWork; i++) {
    pushAudit("provider_work_experience", randomUUID(), null, {
      new: { provider_id: targetProviderId(i + 3), place: `${PII}-work-${i}`, role_title: "Nanny" },
    });
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditBookings; i++) {
    pushAudit("bookings", bookingIds[i % bookingIds.length]!, targetUserId(3), {
      new: { notes: `${PII}-booking-${i}`, status: "cancelled" },
    });
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditCancellations; i++) {
    pushAudit("booking_cancellations", randomUUID(), targetUserId(4), {
      new: { booking_id: bookingIds[i % bookingIds.length], note: `${PII}-cancel-${i}` },
    });
  }

  for (let i = 1; i <= CLEANUP_EXPECTED.auditReviews; i++) {
    pushAudit("reviews", randomUUID(), targetUserId(5), {
      new: { comment: `${PII}-review-${i}` },
    });
  }

  pushAudit("payments", IDS.moneyPayment, targetUserId(3), {
    old: { amount: 200, note: "KEEP-MONEY-1" },
    new: { amount: 250.5, note: "KEEP-MONEY-1" },
    diff: { amount: 250.5 },
  });

  pushAudit("profiles", IDS.active, IDS.active, {
    new: { governorate: `${PII}-ACTIVE-GOV` },
  });
  pushAudit("profiles", IDS.deletedAfter, IDS.deletedAfter, {
    new: { governorate: `${PII}-LATE-GOV` },
  });

  const filler =
    CLEANUP_EXPECTED.auditInScope - CLEANUP_EXPECTED.auditScrub - 1; /* money audit in scope */
  for (let i = 0; i < filler; i++) {
    const uid = targetUserId((i % accounts) + 1);
    pushAudit("profiles", uid, uid, {
      new: { full_name: "Deleted user", avatar_url: `avatar-${i}` },
    });
  }

  await db.exec(auditSql.join("\n"));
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
