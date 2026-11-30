import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";

// 20261130190000_r5_admin_fixes.sql: settings and subjects audit (#694, #705),
// KYC files in Storage (#695), retry-safe money records (#696), hygiene (#697)
// and the admin test email (#699).

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function count(sql: string, params?: unknown[]): Promise<number> {
  const rows = await queryRows<{ n: number }>(db, sql, params);
  return Number(rows[0]?.n ?? 0);
}

describe("#694 settings are audited and can't be deleted", () => {
  it("logs an admin change with the key and the old and new values", async () => {
    const before = await count(
      `SELECT count(*)::int AS n FROM public.audit_logs WHERE entity = 'settings'`,
    );
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `UPDATE public.settings SET value = jsonb_build_object('r5', true) WHERE key = 'currency' RETURNING key`,
    );
    expect(res.ok, res.error).toBe(true);
    const rows = await queryRows<{
      actor_id: string;
      actor_role: string;
      action: string;
      old_key: string;
      new_value: unknown;
    }>(
      db,
      `SELECT actor_id::text, actor_role, action, old_values->>'key' AS old_key, new_values->'value' AS new_value
       FROM public.audit_logs WHERE entity = 'settings' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(
      await count(`SELECT count(*)::int AS n FROM public.audit_logs WHERE entity = 'settings'`),
    ).toBe(before + 1);
    expect(rows[0]).toMatchObject({
      actor_id: IDS.adminUser,
      actor_role: "admin",
      action: "UPDATE",
      old_key: "currency",
      new_value: { r5: true },
    });
  });

  it("doesn't log the email worker's own status refresh", async () => {
    const before = await count(
      `SELECT count(*)::int AS n FROM public.audit_logs WHERE entity = 'settings'`,
    );
    await asServiceRole(db, () =>
      db.query(`SELECT public.record_email_delivery_status(true, 'famyeg.com')`),
    );
    expect(
      await count(`SELECT count(*)::int AS n FROM public.audit_logs WHERE entity = 'settings'`),
    ).toBe(before);
  });

  it("an admin can't delete a setting key from the API", async () => {
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `DELETE FROM public.settings WHERE key = 'currency' RETURNING key`,
    );
    expect(res.ok && (res.rows ?? []).length > 0).toBe(false);
    expect(
      await count(`SELECT count(*)::int AS n FROM public.settings WHERE key = 'currency'`),
    ).toBe(1);
  });
});

describe("#705 teaching subjects are audited", () => {
  it("logs a subject rename", async () => {
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `UPDATE public.teaching_subjects SET name_en = name_en || ' ' WHERE code = 'lang_english' RETURNING id`,
    );
    expect(res.ok, res.error).toBe(true);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM public.audit_logs WHERE entity = 'teaching_subjects' AND action = 'UPDATE'`,
      ),
    ).toBeGreaterThan(0);
  });
});

describe("#696 money records are safe to retry", () => {
  it("a retried payout returns the first record and records it once", async () => {
    const seed = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_provider_ledger_adjustment($1, 'credit', 500, 'r5 seed', NULL, $2) AS id`,
      [IDS.provider, randomUUID()],
    );
    expect(seed.ok, seed.error).toBe(true);

    const key = randomUUID();
    const sql = `SELECT public.admin_record_provider_payout($1, 200, 'TR-R5', 'payout', NULL, $2) AS id`;
    const first = await tryAsUser(db, IDS.adminUser, sql, [IDS.provider, key]);
    const retry = await tryAsUser(db, IDS.adminUser, sql, [IDS.provider, key]);
    expect(first.ok, first.error).toBe(true);
    expect(retry.ok, retry.error).toBe(true);
    expect(retry.rows![0]!.id).toBe(first.rows![0]!.id);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM public.provider_ledger_entries WHERE idempotency_key LIKE $1`,
        [`%:${key}`],
      ),
    ).toBe(1);

    const conflict = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_record_provider_payout($1, 150, 'TR-R5', 'payout', NULL, $2) AS id`,
      [IDS.provider, key],
    );
    expect(conflict.ok).toBe(false);
    expect(conflict.error).toMatch(/LEDGER_IDEMPOTENCY_CONFLICT/);
  });

  it("a retried debt payment and adjustment are recorded once", async () => {
    const seed = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_provider_ledger_adjustment($1, 'debit', 900, 'r5 debt seed', NULL, $2) AS id`,
      [IDS.provider, randomUUID()],
    );
    expect(seed.ok, seed.error).toBe(true);

    const key = randomUUID();
    const sql = `SELECT public.admin_record_provider_debt_payment($1, 100, 'IP-R5', 'debt', NULL, $2) AS id`;
    const a = await tryAsUser(db, IDS.adminUser, sql, [IDS.provider, key]);
    const b = await tryAsUser(db, IDS.adminUser, sql, [IDS.provider, key]);
    expect(a.ok, a.error).toBe(true);
    expect(b.rows![0]!.id).toBe(a.rows![0]!.id);

    const adjKey = randomUUID();
    const adj = `SELECT public.admin_provider_ledger_adjustment($1, 'credit', 25, 'fix', NULL, $2) AS id`;
    const c = await tryAsUser(db, IDS.adminUser, adj, [IDS.provider, adjKey]);
    const d = await tryAsUser(db, IDS.adminUser, adj, [IDS.provider, adjKey]);
    expect(c.ok, c.error).toBe(true);
    expect(d.rows![0]!.id).toBe(c.rows![0]!.id);
  });

  it("still works without a key (old callers)", async () => {
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_provider_ledger_adjustment($1, 'credit', 5, 'no key') AS id`,
      [IDS.provider],
    );
    expect(res.ok, res.error).toBe(true);
  });
});

describe("#695 KYC files", () => {
  it("an approved provider can't delete identity documents, or a verified certificate's file", async () => {
    const provider = await queryRows<{ user_id: string }>(
      db,
      `SELECT profile_id::text AS user_id FROM public.providers WHERE id = $1`,
      [IDS.provider],
    );
    const providerUser = provider[0]!.user_id;
    const docs = await tryAsUser(
      db,
      providerUser,
      `SELECT public.provider_storage_file_deletable('provider-documents', $1) AS ok`,
      [`${IDS.provider}/national-id.jpg`],
    );
    expect(docs.ok, docs.error).toBe(true);
    expect(docs.rows![0]!.ok).toBe(false);

    const path = `${IDS.provider}/cert-${randomUUID()}.pdf`;
    const cert = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.provider_certificates (provider_id, title, issuer, file_path)
       VALUES ($1, 'Ijaza', 'Al-Azhar', $2) RETURNING id`,
      [IDS.provider, path],
    );
    const pending = await tryAsUser(
      db,
      providerUser,
      `SELECT public.provider_storage_file_deletable('provider-credentials', $1) AS ok`,
      [path],
    );
    expect(pending.rows![0]!.ok).toBe(true);

    const review = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_review_provider_certificate($1, 'verified', NULL)`,
      [cert[0]!.id],
    );
    expect(review.ok, review.error).toBe(true);
    const verified = await tryAsUser(
      db,
      providerUser,
      `SELECT public.provider_storage_file_deletable('provider-credentials', $1) AS ok`,
      [path],
    );
    expect(verified.rows![0]!.ok).toBe(false);

    const other = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.provider_storage_file_deletable('provider-credentials', $1) AS ok`,
      [path],
    );
    expect(other.rows![0]!.ok).toBe(false);
  });
});

describe("#697 hygiene", () => {
  it("revokes broad grants and the public admin helpers", async () => {
    const rows = await queryRows<Record<string, boolean>>(
      db,
      `SELECT
         has_table_privilege('authenticated', 'public.audit_logs', 'DELETE') AS audit_delete,
         has_table_privilege('authenticated', 'public.provider_ledger_entries', 'UPDATE') AS ledger_update,
         has_table_privilege('anon', 'public.audit_logs', 'SELECT') AS anon_audit_read,
         has_table_privilege('anon', 'public.settings', 'DELETE') AS anon_settings_delete,
         has_function_privilege('anon', 'public.admin_wallet_category_label(text)', 'EXECUTE') AS anon_label,
         has_function_privilege('anon', 'public.admin_section_review_notification_copy(text, text)', 'EXECUTE') AS anon_copy`,
    );
    expect(rows[0]).toEqual({
      audit_delete: false,
      ledger_update: false,
      anon_audit_read: false,
      anon_settings_delete: false,
      anon_label: false,
      anon_copy: false,
    });
  });

  it("the legacy wallet RPC only credits customers", async () => {
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_adjust_customer_wallet($1, 'credit', 5, 'r5', NULL, $2)`,
      [IDS.adminUser, randomUUID()],
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Customer not found/);
  });
});

describe("#699 admin test email", () => {
  it("sends the test email to the typed address and reports each channel", async () => {
    const sent = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_send_test_notification($1) AS id`,
      ["  QA.Check@Example.com "],
    );
    expect(sent.ok, sent.error).toBe(true);
    const id = sent.rows![0]!.id as string;
    const email = await queryRows<{ status: string; override_email: string }>(
      db,
      `SELECT status, override_email FROM public.notification_email_outbox WHERE notification_id = $1`,
      [id],
    );
    expect(email[0]).toEqual({ status: "queued", override_email: "qa.check@example.com" });

    const claimed = await asServiceRole(db, () =>
      queryRows<{ to_email: string; notification_id: string }>(
        db,
        `SELECT to_email, notification_id::text FROM public.claim_notification_email_batch(100, 5)`,
      ),
    );
    expect(claimed.find((r) => r.notification_id === id)?.to_email).toBe("qa.check@example.com");

    const result = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_test_notification_result($1) AS r`,
      [id],
    );
    expect(result.ok, result.error).toBe(true);
    const r = result.rows![0]!.r as { push: { status: string } | null; email: { status: string } };
    expect(r.email.status).toBe("processing");
    expect(r.push).not.toBeNull();

    const body = await queryRows<{ body_ar: string }>(
      db,
      `SELECT body_ar FROM public.notifications WHERE id = $1`,
      [id],
    );
    expect(body[0]!.body_ar.endsWith(".")).toBe(false);
  });

  it("rejects a bad address and other people's results", async () => {
    const bad = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_send_test_notification($1)`,
      ["not-an-email"],
    );
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/TEST_NOTIFICATION_EMAIL_INVALID/);

    const someone = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.admin_test_notification_result($1)`,
      [randomUUID()],
    );
    expect(someone.ok).toBe(false);
  });
});
