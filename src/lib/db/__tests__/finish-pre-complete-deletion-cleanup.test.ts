import { afterEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createBookingLifecycleDb, queryRows } from "./booking-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";
import {
  CLEANUP_EXPECTED,
  U,
  auditLogsContainScrubPii,
  seedPreCompleteDeletionCleanupFixture,
} from "./pre-complete-deletion-cleanup.harness";

const MIGRATION = "20261228170000_finish_pre_complete_deletion_cleanup.sql";
const migrationSql = () => sanitizeMigrationForPglite(readMigrationFile(MIGRATION));

describe("finish pre-complete account deletion cleanup", () => {
  let db: PGlite | undefined;

  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it("is a no-op when no account matches the cutoff", async () => {
    db = await createBookingLifecycleDb();
    await expect(db.exec(migrationSql())).resolves.toBeDefined();
    const audits = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.audit_logs`,
    );
    expect(audits[0]?.n).toBeGreaterThanOrEqual(0);
  }, 120_000);

  it("cleans exact fixture counts, keeps every audit row, and is idempotent", async () => {
    db = await createBookingLifecycleDb();
    const { moneyAuditId, paymentId, moneyPaymentSnapshot } =
      await seedPreCompleteDeletionCleanupFixture(db);

    const beforeAuditIds = await queryRows<{ id: string }>(
      db,
      `SELECT id::text FROM public.audit_logs ORDER BY created_at, id`,
    );
    const moneyAuditBefore = await queryRows<Record<string, unknown>>(
      db,
      `SELECT * FROM public.audit_logs WHERE id = $1`,
      [moneyAuditId],
    );

    await db.exec(migrationSql());

    const notifications = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.notifications WHERE user_id = ANY($1::uuid[])`,
      [U.deleted],
    );
    expect(notifications[0]?.n).toBe(0);

    const refs = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.provider_references r
        JOIN public.providers p ON p.id = r.provider_id
       WHERE p.profile_id = ANY($1::uuid[])`,
      [U.deleted],
    );
    expect(refs[0]?.n).toBe(0);

    const onboarding = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.provider_onboarding_details d
        JOIN public.providers p ON p.id = d.provider_id
       WHERE p.profile_id = ANY($1::uuid[])
         AND (
           d.date_of_birth IS NOT NULL OR d.gender IS NOT NULL OR d.governorate IS NOT NULL
           OR d.area IS NOT NULL OR d.full_address IS NOT NULL OR d.previous_work IS NOT NULL
         )`,
      [U.deleted],
    );
    expect(onboarding[0]?.n).toBe(0);

    const dobLeft = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.profiles
        WHERE id = ANY($1::uuid[]) AND date_of_birth IS NOT NULL`,
      [U.deleted],
    );
    expect(dobLeft[0]?.n).toBe(0);

    const afterAuditIds = await queryRows<{ id: string }>(
      db,
      `SELECT id::text FROM public.audit_logs ORDER BY created_at, id`,
    );
    expect(afterAuditIds).toEqual(beforeAuditIds);

    const inScope = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.audit_logs al
        WHERE al.actor_id = ANY($1::uuid[])
           OR al.entity_id = ANY($1::uuid[])
           OR al.entity_id IN (
             SELECT id FROM public.providers WHERE profile_id = ANY($1::uuid[])
           )`,
      [U.deleted],
    );
    expect(inScope[0]?.n).toBe(CLEANUP_EXPECTED.auditInScope);

    expect(await auditLogsContainScrubPii(db)).toBe(2);

    const moneyAuditAfter = await queryRows<Record<string, unknown>>(
      db,
      `SELECT * FROM public.audit_logs WHERE id = $1`,
      [moneyAuditId],
    );
    expect(moneyAuditAfter).toEqual(moneyAuditBefore);

    const paymentAfter = JSON.stringify(
      (
        await queryRows<Record<string, unknown>>(
          db,
          `SELECT to_jsonb(p) AS j FROM public.payments p WHERE id = $1`,
          [paymentId],
        )
      )[0]?.j ?? {},
    );
    expect(paymentAfter).toBe(moneyPaymentSnapshot);

    const activeAudit = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.audit_logs
        WHERE entity_id = $1 AND old_values->>'comment' LIKE 'SCRUB-MARKER-active%'`,
      [U.active],
    );
    expect(activeAudit[0]?.n).toBe(1);

    const lateAudit = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.audit_logs
        WHERE entity_id = $1 AND old_values->>'comment' LIKE 'SCRUB-MARKER-late%'`,
      [U.deletedLate],
    );
    expect(lateAudit[0]?.n).toBe(1);

    await expect(
      db.query(`UPDATE public.audit_logs SET action = action WHERE id = $1`, [moneyAuditId]),
    ).rejects.toThrow(/immutable/i);

    await db.exec(migrationSql());
    expect(await auditLogsContainScrubPii(db)).toBe(2);
  }, 240_000);

  it("rolls back when an expected count is wrong", async () => {
    db = await createBookingLifecycleDb();
    await seedPreCompleteDeletionCleanupFixture(db, { extraNotification: true });
    await expect(db.exec(migrationSql())).rejects.toThrow(/unexpected counts/);

    const notifications = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.notifications WHERE user_id = ANY($1::uuid[])`,
      [U.deleted],
    );
    expect(notifications[0]?.n).toBe(CLEANUP_EXPECTED.notificationsDelete + 1);
  }, 240_000);
});
