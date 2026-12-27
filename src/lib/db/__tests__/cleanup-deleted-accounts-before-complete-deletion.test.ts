import { afterEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  BOOKING_SYSTEM_AUDIT_REASON,
  BOOKING_SYSTEM_CANCELLATION_REASON,
  CLEANUP_EXPECTED,
  DELETED_BEFORE_CUTOFF,
  GHOST_BOOKING_CANCELLATION_ONLY,
  IDS,
  auditRowsWithMarker,
  createCleanupTestDb,
  expectedAuditRowAfter,
  fetchAuditLogs,
  readCleanupMigration,
  seedCleanupFixture,
  snapshotMoneyAudit,
} from "./cleanup-deleted-accounts-before-complete-deletion.harness";

const PII = "PII-DELETED-CLEANUP";

describe("cleanup deleted accounts before complete_account_deletion", () => {
  let db: PGlite | undefined;

  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it("does nothing when no matching deleted account exists", async () => {
    db = await createCleanupTestDb();
    await db.exec(`
      INSERT INTO public.profiles (id, full_name, deleted_at) VALUES
        ('${IDS.active}', 'active', NULL);
      INSERT INTO public.notifications (user_id) VALUES ('${IDS.active}');
    `);
    await db.exec(readCleanupMigration());
    const n = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.notifications`);
    expect(n.rows[0]?.n).toBe(1);
  });

  it("cleans leftovers and audit rows, preserves non-scrubbed columns, and idempotency on second run", async () => {
    db = await createCleanupTestDb();
    await seedCleanupFixture(db);
    const moneyBefore = await snapshotMoneyAudit(db);
    const auditsBefore = await fetchAuditLogs(db);
    expect(
      auditsBefore.some((r) => r.action === "INSERT" && r.old_values === null && r.diff === null),
    ).toBe(true);

    await db.exec(readCleanupMigration());

    expect(
      (
        await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.notifications n
             JOIN public.profiles p ON p.id = n.user_id
            WHERE p.deleted_at IS NOT NULL AND p.deleted_at < '2026-12-24 00:00:00+00'`,
        )
      ).rows[0]?.n,
    ).toBe(0);
    expect(
      (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.provider_references`))
        .rows[0]?.n,
    ).toBe(0);
    expect(
      (
        await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.provider_onboarding_details
            WHERE governorate IS NOT NULL OR area IS NOT NULL`,
        )
      ).rows[0]?.n,
    ).toBe(0);
    expect(
      (
        await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.profiles
            WHERE deleted_at = $1 AND (date_of_birth IS NOT NULL OR governorate IS NOT NULL)`,
          [DELETED_BEFORE_CUTOFF],
        )
      ).rows[0]?.n,
    ).toBe(0);

    expect(await auditRowsWithMarker(db, PII)).toBe(2);
    expect(await snapshotMoneyAudit(db)).toBe(moneyBefore);

    const auditsAfter = await fetchAuditLogs(db);
    expect(auditsAfter).toHaveLength(auditsBefore.length);
    const afterById = new Map(auditsAfter.map((r) => [r.id, r]));
    for (const before of auditsBefore) {
      const after = afterById.get(before.id);
      expect(after).toBeDefined();
      expect(after).toEqual(expectedAuditRowAfter(before));
    }
    expect(
      auditsAfter.filter((r) => r.old_values === null && r.diff === null).length,
    ).toBeGreaterThan(0);
    expect(
      auditsAfter.filter(
        (r) =>
          r.entity === "bookings" &&
          r.new_values?.cancellation_reason === BOOKING_SYSTEM_CANCELLATION_REASON &&
          r.reason === BOOKING_SYSTEM_AUDIT_REASON,
      ),
    ).toHaveLength(14);

    await db.exec(readCleanupMigration());
    expect(await auditRowsWithMarker(db, PII)).toBe(2);
    expect(await fetchAuditLogs(db)).toEqual(auditsAfter);
    expect(
      auditsAfter.some(
        (r) =>
          r.entity === "booking_cancellations" &&
          r.actor_id === null &&
          r.new_values?.booking_id === GHOST_BOOKING_CANCELLATION_ONLY,
      ),
    ).toBe(true);
  });

  it("rolls back when counts do not match", async () => {
    db = await createCleanupTestDb();
    await seedCleanupFixture(db, { targetAccountCount: 11 });
    await expect(db.exec(readCleanupMigration())).rejects.toThrow(/unexpected counts/);
    expect(
      (
        await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.notifications n
             JOIN public.profiles p ON p.id = n.user_id
            WHERE p.deleted_at IS NOT NULL AND p.deleted_at < '2026-12-24 00:00:00+00'`,
        )
      ).rows[0]?.n,
    ).toBe(CLEANUP_EXPECTED.notificationsDelete);
    expect(await auditRowsWithMarker(db, PII)).toBeGreaterThan(60);
  });

  it("rolls back when one leftover count is off", async () => {
    db = await createCleanupTestDb();
    await seedCleanupFixture(db, { notificationCount: CLEANUP_EXPECTED.notificationsDelete - 1 });
    await expect(db.exec(readCleanupMigration())).rejects.toThrow(/unexpected counts/);
    expect(
      (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.notifications`)).rows[0]
        ?.n,
    ).toBe(CLEANUP_EXPECTED.notificationsDelete + 1);
  });

  it("leaves active and post-cutoff deleted accounts and their audits untouched", async () => {
    db = await createCleanupTestDb();
    await seedCleanupFixture(db);
    const auditsBefore = await fetchAuditLogs(db);
    const activeAuditBefore = auditsBefore.find((r) => r.entity_id === IDS.active);
    const lateAuditBefore = auditsBefore.find((r) => r.entity_id === IDS.deletedAfter);
    expect(activeAuditBefore).toBeDefined();
    expect(lateAuditBefore).toBeDefined();

    await db.exec(readCleanupMigration());

    const activeGov = (
      await db.query<{ g: string }>(`SELECT governorate AS g FROM public.profiles WHERE id = $1`, [
        IDS.active,
      ])
    ).rows[0]?.g;
    expect(activeGov).toBe(`${PII}-ACTIVE-GOV`);
    const lateGov = (
      await db.query<{ g: string }>(`SELECT governorate AS g FROM public.profiles WHERE id = $1`, [
        IDS.deletedAfter,
      ])
    ).rows[0]?.g;
    expect(lateGov).toBe(`${PII}-LATE-GOV`);
    expect(
      (
        await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.notifications WHERE user_id = $1`,
          [IDS.active],
        )
      ).rows[0]?.n,
    ).toBe(1);

    const auditsAfter = await fetchAuditLogs(db);
    expect(auditsAfter.find((r) => r.id === activeAuditBefore!.id)).toEqual(activeAuditBefore);
    expect(auditsAfter.find((r) => r.id === lateAuditBefore!.id)).toEqual(lateAuditBefore);
  });

  it("still refuses direct audit_logs updates after the migration", async () => {
    db = await createCleanupTestDb();
    await seedCleanupFixture(db);
    await db.exec(readCleanupMigration());
    const anyId = (await db.query<{ id: string }>(`SELECT id FROM public.audit_logs LIMIT 1`))
      .rows[0]!.id;
    await expect(
      db.query(`UPDATE public.audit_logs SET action = action WHERE id = $1`, [anyId]),
    ).rejects.toThrow(/immutable/i);
  });

  it("removes scrubbed field values from in-scope audit_logs (PII markers only outside controls)", async () => {
    db = await createCleanupTestDb();
    await seedCleanupFixture(db);
    await db.exec(readCleanupMigration());
    const inScopePii = await db.query<{ n: number }>(
      `WITH target_users AS (
         SELECT id FROM public.profiles
          WHERE deleted_at IS NOT NULL AND deleted_at < '2026-12-24 00:00:00+00'
       )
       SELECT count(*)::int AS n FROM public.audit_logs al
        WHERE (
          al.actor_id IN (SELECT id FROM target_users)
          OR al.entity_id IN (SELECT id FROM target_users)
        )
          AND to_jsonb(al)::text LIKE $1`,
      [`%${PII}%`],
    );
    expect(inScopePii.rows[0]?.n).toBe(0);
    expect(await auditRowsWithMarker(db, PII)).toBe(2);
  });
});
