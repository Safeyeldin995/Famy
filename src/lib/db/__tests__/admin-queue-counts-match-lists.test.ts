/**
 * Contract (migration 20261217180000_admin_queue_counts_match_lists.sql): every provider
 * «مطلوب منك» badge (admin_work_queue_counts) equals the number of rows its list shows
 * (admin_work_queue_provider_ids), and deleted accounts are in neither.
 * 20261217200000: the certificates badge and list also leave out deleted accounts, rejected
 * providers and certificates whose provider is not a provider identity (orphan).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole, createBookingLifecycleDb, IDS, queryRows, seedLifecycleBooking, tryAsUser,
} from "./booking-lifecycle.harness";

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  // Providers, services and the admin role come from the lifecycle seed.
  await seedLifecycleBooking(db, { status: "confirmed" });
  // Two pending subject groups for the approved provider; the other provider applied, then deleted the account.
  await asServiceRole(db, async () => {
    await db.exec(`
      SELECT set_config('app.onboarding_status_transition', '1', true);
      UPDATE public.providers SET onboarding_status = 'SUBMITTED', deleted_at = now() WHERE id = '${IDS.otherProvider}';
    `);
    await db.exec(`
      INSERT INTO public.provider_teaching_capabilities
        (provider_id, service_id, subject_id, curriculum_id, level_id, session_duration_min, session_price, status)
      SELECT '${IDS.provider}', s.id, sub.id, c.id, l.id, 60, 400, 'pending'
      FROM (SELECT id FROM public.services LIMIT 1) s,
           (SELECT id FROM public.teaching_subjects ORDER BY id LIMIT 2) sub,
           (SELECT id FROM public.teaching_curricula LIMIT 1) c,
           (SELECT id FROM public.teaching_levels LIMIT 1) l;
    `);
  });
}, 180_000);

afterAll(async () => {
  await db?.close();
});

const PROVIDER_QUEUES = [
  "new_applications",
  "resubmitted_applications",
  "applications_over_sla",
  "new_service_requests",
  "price_change_requests",
  "pending_teaching_groups",
  "pending_documents",
  "pending_certificates",
  "documents_expiring_soon",
  "tutors_missing_teaching_data",
];

async function certificateQueue(): Promise<{ badge: number; list: string[] }> {
  const counts = await tryAsUser(db, IDS.adminUser, `SELECT item_count::int AS n FROM public.admin_work_queue_counts() WHERE queue = 'pending_certificates'`);
  const list = await tryAsUser(db, IDS.adminUser, `SELECT provider_id FROM public.admin_work_queue_provider_ids('pending_certificates')`);
  expect(counts.error).toBeUndefined();
  expect(list.error).toBeUndefined();
  return {
    badge: (counts.rows?.[0] as { n: number }).n,
    list: (list.rows as { provider_id: string }[]).map((r) => r.provider_id),
  };
}

async function addPendingCertificate(providerId: string) {
  // Owner connection: provider_certificates has no service-role grant in the harness.
  await (async () => {
    await db.exec(`
      INSERT INTO public.provider_certificates (provider_id, title, issuer, issued_year, file_path, status)
      VALUES ('${providerId}', 'TEFL', 'British Council', 2016, '${providerId}/certificate/x.png', 'pending');
    `);
  })();
}

describe("admin badge counts equal their lists", () => {
  it("each provider queue badge equals admin_work_queue_provider_ids for that queue", async () => {
    const counts = await tryAsUser(db, IDS.adminUser, `SELECT queue, item_count::int AS n FROM public.admin_work_queue_counts()`);
    expect(counts.error).toBeUndefined();
    const byQueue = Object.fromEntries((counts.rows as { queue: string; n: number }[]).map((r) => [r.queue, r.n]));
    expect(byQueue.pending_teaching_groups, "two groups of one tutor count as one tutor").toBe(1);
    for (const queue of PROVIDER_QUEUES) {
      const list = await tryAsUser(db, IDS.adminUser, `SELECT count(*)::int AS n FROM public.admin_work_queue_provider_ids($1)`, [queue]);
      expect(list.error).toBeUndefined();
      expect((list.rows?.[0] as { n: number }).n, `badge ${queue} equals its list`).toBe(byQueue[queue] ?? 0);
    }
  });

  it("leaves deleted accounts out of the applications badge and list", async () => {
    const list = await tryAsUser(db, IDS.adminUser, `SELECT provider_id FROM public.admin_work_queue_provider_ids('new_applications')`);
    expect((list.rows as { provider_id: string }[]).map((r) => r.provider_id)).not.toContain(IDS.otherProvider);
    const rows = await queryRows<{ deleted: boolean }>(db, `SELECT deleted_at IS NOT NULL AS deleted FROM public.providers WHERE id = $1`, [IDS.otherProvider]);
    expect(rows[0]?.deleted).toBe(true);
  });

  it("certificates: badge equals list for an approved provider", async () => {
    await addPendingCertificate(IDS.provider);
    const q = await certificateQueue();
    expect(q.list).toContain(IDS.provider);
    expect(q.badge).toBe(q.list.length);
  });

  it("certificates: a deleted provider is in neither the badge nor the list", async () => {
    await addPendingCertificate(IDS.otherProvider);
    const q = await certificateQueue();
    expect(q.list).not.toContain(IDS.otherProvider);
    expect(q.badge).toBe(q.list.length);
  });

  it("certificates: a rejected provider is in neither the badge nor the list", async () => {
    await asServiceRole(db, async () => {
      await db.exec(`
        SELECT set_config('app.onboarding_status_transition', '1', true);
        UPDATE public.providers SET onboarding_status = 'REJECTED', deleted_at = NULL WHERE id = '${IDS.otherProvider}';
      `);
    });
    const q = await certificateQueue();
    expect(q.list).not.toContain(IDS.otherProvider);
    expect(q.badge).toBe(q.list.length);
  });

  it("certificates: an orphan certificate (provider without the provider role) is in neither", async () => {
    await asServiceRole(db, async () => {
      await db.exec(`
        SELECT set_config('app.onboarding_status_transition', '1', true);
        UPDATE public.providers SET onboarding_status = 'APPROVED' WHERE id = '${IDS.otherProvider}';
        DELETE FROM public.user_roles WHERE user_id = '${IDS.otherProviderUser}' AND role = 'provider';
      `);
    });
    const q = await certificateQueue();
    expect(q.list).not.toContain(IDS.otherProvider);
    expect(q.badge).toBe(q.list.length);
  });
});
