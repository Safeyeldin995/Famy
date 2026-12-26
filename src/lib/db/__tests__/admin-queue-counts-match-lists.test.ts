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

/**
 * The list each non-provider badge opens, written with the list screen's own filters
 * (AdminWorkQueue.tsx routes). Each badge must equal its list's row count.
 */
const ROW_LISTS: Record<string, string> = {
  // /admin/service-requests (admin-service-request-queries.ts): pending services of approved providers.
  new_service_requests: `SELECT count(*)::int AS n FROM public.provider_services ps JOIN public.providers p ON p.id = ps.provider_id
    WHERE ps.status = 'pending' AND p.onboarding_status = 'APPROVED'`,
  // /admin/payments «تحتاج إجراء» + fee tab: the payments page reads the same counts RPC.
  payments_pending_review: `SELECT COALESCE((public.admin_payment_queue_counts() ->> 'decisions_total')::int, 0) AS n`,
  // /admin/bookings?statuses=disputed,no_show
  bookings_needing_action: `SELECT count(*)::int AS n FROM public.bookings WHERE status IN ('disputed', 'no_show')`,
  // /admin/cases: disputes, tickets and no-show reports that are still open.
  open_cases: `SELECT ((SELECT count(*) FROM public.disputes WHERE status IN ('open', 'info_requested'))
    + (SELECT count(*) FROM public.support_tickets WHERE status IN ('open', 'pending'))
    + (SELECT count(*) FROM public.no_show_reports WHERE status IN ('open', 'info_requested')))::int AS n`,
  online_session_reviews: `SELECT count(*)::int AS n FROM public.online_session_admin_reviews WHERE status = 'open'`,
  online_lesson_issue_reports: `SELECT count(*)::int AS n FROM public.online_lesson_issue_reports WHERE status = 'open'`,
  ugc_reports: `SELECT count(*)::int AS n FROM public.ugc_reports WHERE status = 'open'`,
  provider_incidents: `SELECT count(*)::int AS n FROM public.provider_incidents
    WHERE status IN ('open', 'investigating')`,
  pending_settlements: `SELECT count(*)::int AS n FROM public.provider_settlements WHERE status = 'pending'`,
  elder_visit_reports_needs_doctor: `SELECT count(*)::int AS n FROM public.elder_visit_reports
    WHERE general_condition = 'needs_doctor' AND created_at > now() - interval '30 days'`,
  providers_at_cash_limit: `SELECT count(*)::int AS n FROM public.providers p
    WHERE p.onboarding_status = 'APPROVED' AND public.provider_cash_debt_blocked(p.id)
      AND p.id IN (SELECT provider_id FROM public.admin_provider_identity_ids())`,
  // /admin/bookings?filter=lifecycle_attention
  bookings_lifecycle_attention: `SELECT count(*)::int AS n FROM public.bookings b, public.booking_expiry_settings() s
    WHERE (b.status = 'confirmed' AND b.end_at < now())
       OR (b.status = 'arrived' AND b.status_changed_at < now() - interval '30 minutes')
       OR (b.status = 'completion_requested' AND b.completion_requested_at IS NOT NULL
           AND b.completion_requested_at < s.completion_auto_from
           AND b.completion_requested_at < now() - interval '12 hours')
       OR (b.status = 'in_progress' AND now() > b.start_at + (b.end_at - b.start_at) + interval '2 hours')`,
};

const PROVIDER_QUEUES = [
  "new_applications",
  "resubmitted_applications",
  "applications_over_sla",
  "price_change_requests",
  "pending_services",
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

  it("every badge in admin_work_queue_counts equals its list's row count", async () => {
    // Make the money and booking queues non-empty: one pending service, one disputed booking.
    // Fixture write past the admin-only status guard (owner connection, triggers off).
    await db.exec(`
      SET session_replication_role = replica;
      UPDATE public.provider_services SET status = 'pending'
      WHERE id = (SELECT id FROM public.provider_services WHERE provider_id = '${IDS.provider}' LIMIT 1);
      SET session_replication_role = origin;
    `);
    await seedLifecycleBooking(db, { status: "disputed" }).catch(() => undefined);
    const counts = await tryAsUser(db, IDS.adminUser, `SELECT queue, item_count::int AS n FROM public.admin_work_queue_counts()`);
    expect(counts.error).toBeUndefined();
    const rows = counts.rows as { queue: string; n: number }[];
    const covered = new Set([...PROVIDER_QUEUES, ...Object.keys(ROW_LISTS)]);
    for (const { queue, n } of rows) {
      expect(covered.has(queue), `badge ${queue} has a list check`).toBe(true);
      if (ROW_LISTS[queue]) {
        // Lists that read tables admins reach through RPCs are counted on the owner connection;
        // the payments counts RPC itself needs the admin session.
        const listCount = queue === "payments_pending_review"
          ? ((await tryAsUser(db, IDS.adminUser, ROW_LISTS[queue])).rows?.[0] as { n: number } | undefined)?.n
          : (await queryRows<{ n: number }>(db, ROW_LISTS[queue]))[0]?.n;
        expect(n, `badge ${queue} equals its list`).toBe(listCount);
      } else {
        const list = await tryAsUser(db, IDS.adminUser, `SELECT count(*)::int AS n FROM public.admin_work_queue_provider_ids($1)`, [queue]);
        expect(list.error, queue).toBeUndefined();
        expect(n, `badge ${queue} equals its list`).toBe((list.rows?.[0] as { n: number }).n);
      }
    }
    const byQueue = Object.fromEntries(rows.map((r) => [r.queue, r.n]));
    expect(byQueue.pending_services, "pending service shows on the badge").toBeGreaterThan(0);
    expect(byQueue.new_service_requests).toBeGreaterThan(0);
  });
});
