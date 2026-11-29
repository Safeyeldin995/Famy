import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
  tryAsUser,
} from "./provider-lifecycle.harness";

// Final audit round 3: #630 (section changes in the admin audit log) and
// #632 («بتدرس لمين؟» is a required choice for a language). #636 lives in
// student-parent-links.test.ts.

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

async function one<T extends Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T> {
  const rows = await queryRows<T>(db, sql, params);
  if (!rows[0]) throw new Error(`missing row for ${sql}`);
  return rows[0];
}

describe("#630: section changes go to the admin audit log", () => {
  beforeEach(async () => {
    // Seeds the admin (aal2 in tryAsUser), the customer and the provider.
    await seedDraftProvider(db);
  });

  async function music() {
    return one<{ id: string; online_allowed: boolean; name_ar: string; sort_order: number }>(
      `SELECT id, online_allowed, name_ar, sort_order FROM public.categories WHERE slug = 'music'`,
    );
  }

  async function auditRows(categoryId: string) {
    return queryRows<{
      actor_id: string | null;
      actor_role: string | null;
      action: string;
      reason: string | null;
      old_values: Record<string, unknown> | null;
      new_values: Record<string, unknown> | null;
      diff: Record<string, unknown> | null;
    }>(
      db,
      `SELECT actor_id::text, actor_role, action, reason, old_values, new_values, diff
         FROM public.audit_logs
        WHERE entity = 'categories' AND entity_id = $1
        ORDER BY created_at, id`,
      [categoryId],
    );
  }

  it("records who, before, after and the note for online on/off", async () => {
    const cat = await music();
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_update_category($1, p_online_allowed => $2, p_note => $3) AS r`,
      [cat.id, !cat.online_allowed, "  Music back online for the pilot  "],
    );
    expect(res.error).toBeUndefined();
    expect((res.rows?.[0]?.r as { online_allowed: boolean }).online_allowed).toBe(!cat.online_allowed);

    const rows = await auditRows(cat.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: IDS.adminUser,
      actor_role: "admin",
      action: "UPDATE",
      reason: "Music back online for the pilot",
    });
    expect(rows[0]!.old_values?.online_allowed).toBe(cat.online_allowed);
    expect(rows[0]!.new_values?.online_allowed).toBe(!cat.online_allowed);
    expect(rows[0]!.diff).toHaveProperty("online_allowed", !cat.online_allowed);
  });

  it("records on/off, rename and order, and leaves the note empty when none is given", async () => {
    const cat = await music();
    const off = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_update_category($1, p_is_active => false) AS r`,
      [cat.id],
    );
    expect(off.error).toBeUndefined();
    const rename = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_update_category($1, p_name_en => 'Music', p_name_ar => 'مزيكا',
                                           p_sort_order => 3, p_note => 'Shorter name') AS r`,
      [cat.id],
    );
    expect(rename.error).toBeUndefined();

    const rows = await auditRows(cat.id);
    expect(rows).toHaveLength(2);
    // Same transaction here, so tell the two rows apart by what changed.
    const offRow = rows.find((r) => r.diff && "is_active" in r.diff);
    const renameRow = rows.find((r) => r.diff && "name_ar" in r.diff);
    expect(offRow).toMatchObject({ actor_id: IDS.adminUser, reason: null });
    expect(offRow!.diff).toHaveProperty("is_active", false);
    expect(renameRow).toMatchObject({ actor_id: IDS.adminUser, reason: "Shorter name" });
    expect(renameRow!.old_values?.name_ar).toBe(cat.name_ar);
    expect(renameRow!.new_values).toMatchObject({ name_ar: "مزيكا", sort_order: 3 });
  });

  it("audits a direct table update too (same trigger as the other admin tables)", async () => {
    const cat = await music();
    // A write outside the RPC (e.g. a script with the service role) is still logged.
    await db.query(`UPDATE public.categories SET sort_order = sort_order + 1 WHERE id = $1`, [cat.id]);
    const rows = await auditRows(cat.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.diff).toHaveProperty("sort_order", cat.sort_order + 1);
  });

  it("refuses non-admins, empty names and empty changes", async () => {
    const cat = await music();
    const customer = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.admin_update_category($1, p_is_active => false)`,
      [cat.id],
    );
    expect(customer.ok).toBe(false);
    expect(String(customer.error)).toMatch(/Admin access required/);
    const provider = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.admin_update_category($1, p_online_allowed => true)`,
      [cat.id],
    );
    expect(provider.ok).toBe(false);

    const blank = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_update_category($1, p_name_ar => '   ')`,
      [cat.id],
    );
    expect(String(blank.error)).toMatch(/CATEGORY_NAME_REQUIRED/);
    const nothing = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_update_category($1, p_note => 'just a note')`,
      [cat.id],
    );
    expect(String(nothing.error)).toMatch(/CATEGORY_NOTHING_TO_CHANGE/);
    expect(await auditRows(cat.id)).toHaveLength(0);
    expect(await music()).toEqual(cat);
  });
});

describe("#632: «بتدرس لمين؟» is required for a language", () => {
  type Ids = { service: string; subject: string; curriculum: string; level: string; level2: string; price: number; duration: number };

  async function languageIds(subjectCode = "lang_english"): Promise<Ids> {
    return one<Ids>(
      `SELECT s.id AS service,
              (SELECT id FROM public.teaching_subjects WHERE code = $1) AS subject,
              (SELECT id FROM public.teaching_curricula WHERE code = 'na') AS curriculum,
              (SELECT id FROM public.teaching_levels WHERE code = 'skill_beginner') AS level,
              (SELECT id FROM public.teaching_levels WHERE code = 'skill_advanced') AS level2,
              COALESCE(s.minimum_price, s.base_price)::int AS price,
              60 AS duration
         FROM public.services s WHERE s.slug = 'language-learning'`,
      [subjectCode],
    );
  }

  async function approvedProvider() {
    await seedDraftProvider(db);
    await db.exec(`
      SELECT set_config('app.onboarding_status_transition', '1', true);
      UPDATE public.providers
         SET onboarding_status = 'APPROVED', offering_mode = 'both'
       WHERE id = '${IDS.provider}';
      SELECT set_config('app.onboarding_status_transition', '', true);
    `);
  }

  async function withLanguageService(ids: Ids) {
    await db.query(`SELECT set_config('app.provider_service_request', '1', true)`);
    await db.query(
      `INSERT INTO public.provider_services (provider_id, service_id, status)
       VALUES ($1, $2, 'pending') ON CONFLICT (provider_id, service_id) DO NOTHING`,
      [IDS.provider, ids.service],
    );
    await db.query(`SELECT set_config('app.provider_service_request', '', true)`);
  }

  function saveGroup(ids: Ids, levels: string[], audience: string | null) {
    return tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_save_teaching_group($1, $2, $3, $4::uuid[], $5, $6, $7) AS r`,
      [ids.service, ids.subject, ids.curriculum, levels, ids.duration, ids.price, audience],
    );
  }

  async function caps(ids: Ids) {
    return queryRows<{ level_id: string; learner_audience: string; learner_audience_confirmed: boolean }>(
      db,
      `SELECT level_id::text, learner_audience, learner_audience_confirmed
         FROM public.provider_teaching_capabilities
        WHERE provider_id = $1 AND subject_id = $2 ORDER BY level_id`,
      [IDS.provider, ids.subject],
    );
  }

  it("refuses a new language without a choice and saves nothing", async () => {
    await approvedProvider();
    const ids = await languageIds();
    await withLanguageService(ids);
    const res = await saveGroup(ids, [ids.level], null);
    expect(res.ok).toBe(false);
    expect(String(res.error)).toMatch(/TEACHING_AUDIENCE_REQUIRED/);
    expect(await caps(ids)).toHaveLength(0);

    const bad = await saveGroup(ids, [ids.level], "teens");
    expect(String(bad.error)).toMatch(/TEACHING_AUDIENCE_INVALID/);
  });

  it("stores the choice as chosen, also for «الاتنين», and keeps it for later levels", async () => {
    await approvedProvider();
    const ids = await languageIds();
    await withLanguageService(ids);
    const first = await saveGroup(ids, [ids.level], "all");
    expect(first.error).toBeUndefined();
    expect(await caps(ids)).toEqual([
      { level_id: ids.level, learner_audience: "all", learner_audience_confirmed: true },
    ]);

    // Editing the language later doesn't ask again.
    const more = await saveGroup(ids, [ids.level, ids.level2], null);
    expect(more.error).toBeUndefined();
    const rows = await caps(ids);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.learner_audience === "all" && r.learner_audience_confirmed)).toBe(true);

    // Changing it applies to every level of that language.
    const kids = await saveGroup(ids, [ids.level, ids.level2], "kids");
    expect(kids.error).toBeUndefined();
    expect((await caps(ids)).map((r) => r.learner_audience)).toEqual(["kids", "kids"]);
  });

  it("does not ask for a non-language subject", async () => {
    await approvedProvider();
    const quran = await one<Ids>(
      `SELECT s.id AS service,
              (SELECT ts.id FROM public.teaching_subjects ts
                 JOIN public.teaching_subject_services tss ON tss.subject_id = ts.id
                WHERE tss.service_id = s.id ORDER BY ts.sort_order LIMIT 1) AS subject,
              (SELECT id FROM public.teaching_curricula WHERE code = 'na') AS curriculum,
              (SELECT stl.level_id FROM public.service_teaching_levels stl
                WHERE stl.service_id = s.id ORDER BY stl.level_id LIMIT 1) AS level,
              NULL AS level2,
              COALESCE(s.minimum_price, s.base_price)::int AS price,
              60 AS duration
         FROM public.services s WHERE s.slug = 'quran-lessons'`,
    );
    await db.exec(`UPDATE public.services SET is_active = true WHERE id = '${quran.service}'`);
    await withLanguageService(quran);
    const res = await saveGroup(quran, [quran.level], null);
    expect(res.error).toBeUndefined();
  });

  it("leaves a row on the silent default untouched and flags it until the tutor chooses", async () => {
    await approvedProvider();
    const ids = await languageIds("lang_french");
    await withLanguageService(ids);
    // A row from before #632: the database default, nobody chose.
    await db.query(
      `INSERT INTO public.provider_teaching_capabilities
         (provider_id, service_id, subject_id, curriculum_id, level_id, session_duration_min,
          session_price, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'approved')`,
      [IDS.provider, ids.service, ids.subject, ids.curriculum, ids.level, ids.duration, ids.price],
    );
    expect(await caps(ids)).toEqual([
      { level_id: ids.level, learner_audience: "all", learner_audience_confirmed: false },
    ]);
    // Its tutor reads the flag on their own rows.
    const own = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT learner_audience_confirmed FROM public.provider_teaching_capabilities WHERE provider_id = $1`,
      [IDS.provider],
    );
    expect(own.rows).toEqual([{ learner_audience_confirmed: false }]);

    // Still unchosen: adding a level needs the choice.
    const more = await saveGroup(ids, [ids.level, ids.level2], null);
    expect(String(more.error)).toMatch(/TEACHING_AUDIENCE_REQUIRED/);

    // Choosing «الاتنين» on the saved language confirms it without changing the audience.
    const set = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_teaching_audience($1, $2, 'all') AS n`,
      [ids.service, ids.subject],
    );
    expect(set.error).toBeUndefined();
    expect(Number(set.rows?.[0]?.n)).toBe(1);
    const after = await caps(ids);
    expect(after).toEqual([
      { level_id: ids.level, learner_audience: "all", learner_audience_confirmed: true },
    ]);
  });

  it("requires the choice in the add-service request too", async () => {
    await approvedProvider();
    const ids = await languageIds("lang_german");
    const group = {
      subject_id: ids.subject,
      curriculum_id: ids.curriculum,
      level_ids: [ids.level],
      session_duration_min: ids.duration,
      session_price: ids.price,
    };
    const missing = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_request_service($1, $2::jsonb, NULL) AS r`,
      [ids.service, JSON.stringify({ teaching_groups: [group] })],
    );
    expect(missing.ok).toBe(false);
    expect(String(missing.error)).toMatch(/TEACHING_AUDIENCE_REQUIRED/);

    const chosen = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_request_service($1, $2::jsonb, NULL) AS r`,
      [ids.service, JSON.stringify({ teaching_groups: [{ ...group, learner_audience: "adults" }] })],
    );
    expect(chosen.error).toBeUndefined();
    expect(await caps(ids)).toEqual([
      { level_id: ids.level, learner_audience: "adults", learner_audience_confirmed: true },
    ]);
  });
});
