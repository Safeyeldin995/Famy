import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
  tryAsAnon,
  tryAsUser,
} from "./provider-lifecycle.harness";

// «لغات» (29 Nov 2026): one service «تعلم لغات», a subject per language, skill
// levels, and an audience (kids / adults / all) per capability. Music is at home only.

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

async function serviceId(slug: string): Promise<string> {
  return (await one<{ id: string }>(`SELECT id FROM public.services WHERE slug = $1`, [slug])).id;
}

async function approveProviderFor(services: string[]) {
  await seedDraftProvider(db);
  await db.exec(`UPDATE public.services SET is_active = true WHERE slug IN ('quran-lessons', 'music-lessons')`);
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition', '1', true);
    UPDATE public.providers
       SET onboarding_status = 'APPROVED', offering_mode = 'both'
     WHERE id = '${IDS.provider}';
    SELECT set_config('app.onboarding_status_transition', '', true);
  `);
  await db.query(`SELECT set_config('app.provider_service_request', '1', true)`);
  for (const s of services) {
    await db.query(
      `INSERT INTO public.provider_services (provider_id, service_id, status)
       VALUES ($1, $2, 'pending')
       ON CONFLICT (provider_id, service_id) DO NOTHING`,
      [IDS.provider, s],
    );
  }
  await db.query(`SELECT set_config('app.provider_service_request', '', true)`);
}

/** Eligibility has its own tests; here every candidate counts as bookable so the audience filter is what is tested. */
async function stubEligibility() {
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.marketplace_eligibility_internal(
      p_provider_id uuid, p_service_id uuid DEFAULT NULL, p_address_id uuid DEFAULT NULL,
      p_service_mode text DEFAULT 'in_person'
    )
    RETURNS TABLE (
      provider_id uuid, service_id uuid, service_name_en text, service_name_ar text,
      identity_valid boolean, account_active boolean, verified boolean,
      service_approved boolean, service_active boolean, effective_price numeric,
      minimum_price numeric, maximum_price numeric, price_valid boolean,
      requirements_complete boolean, evidence_approved boolean, zone_covered boolean,
      address_covered boolean, availability_valid boolean, operational_clear boolean,
      is_eligible boolean, failure_reasons text[]
    ) LANGUAGE sql STABLE AS $f$
      SELECT p_provider_id, p_service_id, NULL::text, NULL::text, true, true, true, true, true,
             NULL::numeric, NULL::numeric, NULL::numeric, true, true, true, true, true, true, true,
             true, ARRAY[]::text[]
    $f$;
  `);
}

async function addCapability(service: string, subjectCode: string, levelCode: string, audience = "all") {
  const ids = await one<{ subject: string; curriculum: string; level: string }>(
    `SELECT (SELECT id FROM public.teaching_subjects WHERE code = $1) AS subject,
            (SELECT id FROM public.teaching_curricula WHERE code = 'na') AS curriculum,
            (SELECT id FROM public.teaching_levels WHERE code = $2) AS level`,
    [subjectCode, levelCode],
  );
  await db.query(
    `INSERT INTO public.provider_teaching_capabilities
       (provider_id, service_id, subject_id, curriculum_id, level_id, session_duration_min,
        session_price, status, learner_audience)
     VALUES ($1, $2, $3, $4, $5, 60, 300, 'approved', $6)`,
    [IDS.provider, service, ids.subject, ids.curriculum, ids.level, audience],
  );
  return ids;
}

async function onlineEligibility(service: string) {
  return one<{ is_eligible: boolean; failure_reasons: string[] }>(
    `SELECT is_eligible, failure_reasons
       FROM public.marketplace_eligibility_internal($1, $2, NULL, 'online')`,
    [IDS.provider, service],
  );
}

describe("languages category", () => {
  it("adds the category, one service, nine language subjects and the skill levels", async () => {
    const cat = await one<{ is_active: boolean; online_allowed: boolean }>(
      `SELECT is_active, online_allowed FROM public.categories WHERE slug = 'languages'`,
    );
    expect(cat).toEqual({ is_active: true, online_allowed: true });

    const svc = await one<{ category: string; requires_teaching_curriculum: boolean; online_allowed: boolean }>(
      `SELECT c.slug AS category, s.requires_teaching_curriculum, s.online_allowed
         FROM public.services s JOIN public.categories c ON c.id = s.category_id
        WHERE s.slug = 'language-learning'`,
    );
    expect(svc).toEqual({ category: "languages", requires_teaching_curriculum: false, online_allowed: true });

    const subjects = await queryRows<{ code: string }>(
      db,
      `SELECT ts.code FROM public.teaching_subject_services tss
         JOIN public.teaching_subjects ts ON ts.id = tss.subject_id
         JOIN public.services s ON s.id = tss.service_id
        WHERE s.slug = 'language-learning' ORDER BY ts.sort_order`,
    );
    expect(subjects.map((r) => r.code)).toEqual([
      "lang_english",
      "lang_arabic_abroad",
      "lang_french",
      "lang_german",
      "lang_italian",
      "lang_spanish",
      "lang_chinese",
      "lang_korean",
      "lang_turkish",
    ]);

    const levels = await queryRows<{ code: string }>(
      db,
      `SELECT l.code FROM public.service_teaching_levels stl
         JOIN public.teaching_levels l ON l.id = stl.level_id
         JOIN public.services s ON s.id = stl.service_id
        WHERE s.slug = 'language-learning' ORDER BY l.code`,
    );
    expect(levels.map((r) => r.code)).toEqual(["skill_advanced", "skill_beginner", "skill_intermediate"]);
  });

  it("matches by language, level and audience", async () => {
    const lang = await serviceId("language-learning");
    await approveProviderFor([lang]);
    const kidsEnglish = await addCapability(lang, "lang_english", "skill_beginner", "kids");
    await stubEligibility();

    const match = async (subject: string, level: string, audience: string | null) => {
      const rows = await queryRows<{ provider_id: string }>(
        db,
        `SELECT provider_id FROM public.match_tutors_for_student($1, $2, NULL, $3, 'online', NULL, $4)`,
        [lang, subject, level, audience],
      );
      return rows.map((r) => String(r.provider_id));
    };

    expect(await match(kidsEnglish.subject, kidsEnglish.level, "kids")).toEqual([IDS.provider]);
    expect(await match(kidsEnglish.subject, kidsEnglish.level, null)).toEqual([IDS.provider]);
    expect(await match(kidsEnglish.subject, kidsEnglish.level, "adults")).toEqual([]);

    const otherLevel = (await one<{ id: string }>(`SELECT id FROM public.teaching_levels WHERE code = 'skill_advanced'`)).id;
    expect(await match(kidsEnglish.subject, otherLevel, "kids")).toEqual([]);

    const french = (await one<{ id: string }>(`SELECT id FROM public.teaching_subjects WHERE code = 'lang_french'`)).id;
    expect(await match(french, kidsEnglish.level, "kids")).toEqual([]);

    // A tutor who teaches everyone fits both audiences.
    await db.query(`UPDATE public.provider_teaching_capabilities SET learner_audience = 'all' WHERE provider_id = $1`, [IDS.provider]);
    expect(await match(kidsEnglish.subject, kidsEnglish.level, "adults")).toEqual([IDS.provider]);
  });

  it("rejects an unknown audience", async () => {
    const lang = await serviceId("language-learning");
    const res = await tryAsAnon(
      db,
      `SELECT * FROM public.match_tutors_for_student($1, NULL, NULL, NULL, 'online', NULL, 'teens')`,
      [lang],
    );
    expect(res.ok).toBe(false);
    expect(String(res.error)).toContain("MATCH_INVALID_AUDIENCE");
  });

  it("lets a tutor set the audience only on their own capabilities", async () => {
    const lang = await serviceId("language-learning");
    await approveProviderFor([lang]);
    const cap = await addCapability(lang, "lang_spanish", "skill_beginner");

    const set = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_teaching_audience($1, $2, 'adults') AS n`,
      [lang, cap.subject],
    );
    expect(set.ok).toBe(true);
    expect(Number(set.rows?.[0]?.n)).toBe(1);
    const row = await one<{ learner_audience: string; status: string }>(
      `SELECT learner_audience, status FROM public.provider_teaching_capabilities WHERE provider_id = $1`,
      [IDS.provider],
    );
    expect(row).toEqual({ learner_audience: "adults", status: "approved" });

    const other = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.provider_set_teaching_audience($1, $2, 'kids') AS n`,
      [lang, cap.subject],
    );
    expect(other.ok).toBe(false);

    const bad = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_teaching_audience($1, $2, 'teens') AS n`,
      [lang, cap.subject],
    );
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("TEACHING_AUDIENCE_INVALID");

    // A new level for the same language keeps the audience the tutor chose.
    await addCapability(lang, "lang_spanish", "skill_advanced");
    const levels = await queryRows<{ learner_audience: string }>(
      db,
      `SELECT learner_audience FROM public.provider_teaching_capabilities WHERE provider_id = $1`,
      [IDS.provider],
    );
    expect(levels.map((r) => r.learner_audience)).toEqual(["adults", "adults"]);
    // Another language starts at «الاتنين».
    await addCapability(lang, "lang_german", "skill_advanced");
    const german = await one<{ learner_audience: string }>(
      `SELECT c.learner_audience FROM public.provider_teaching_capabilities c
         JOIN public.teaching_subjects s ON s.id = c.subject_id
        WHERE c.provider_id = $1 AND s.code = 'lang_german'`,
      [IDS.provider],
    );
    expect(german.learner_audience).toBe("all");
  });

  it("keeps music at home only, Quran and languages online", async () => {
    const music = await serviceId("music-lessons");
    const quran = await serviceId("quran-lessons");
    const lang = await serviceId("language-learning");
    await approveProviderFor([music, quran, lang]);
    await addCapability(music, "music_guitar", "skill_beginner");
    await addCapability(quran, "quran_memorization", "skill_beginner");
    await addCapability(lang, "lang_english", "skill_beginner");

    const musicCat = await one<{ online_allowed: boolean }>(
      `SELECT online_allowed FROM public.categories WHERE slug = 'music'`,
    );
    expect(musicCat.online_allowed).toBe(false);

    const OFF = "This category is not enabled for online sessions";
    const musicOnline = await onlineEligibility(music);
    expect(musicOnline.is_eligible).toBe(false);
    expect(musicOnline.failure_reasons).toContain(OFF);
    expect((await onlineEligibility(quran)).failure_reasons).not.toContain(OFF);
    expect((await onlineEligibility(lang)).failure_reasons).not.toContain(OFF);

    // Switching it back on in admin lifts the online block for music.
    await db.exec(`UPDATE public.categories SET online_allowed = true WHERE slug = 'music'`);
    expect((await onlineEligibility(music)).failure_reasons).not.toContain(OFF);
  });

  it("treats languages as a teaching category everywhere the list is used", async () => {
    const rows = await queryRows<{ proname: string }>(
      db,
      `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prokind = 'f'
          AND pg_get_functiondef(p.oid) LIKE '%''tutoring'', ''quran'', ''music'')%'`,
    );
    expect(rows).toEqual([]);
    const phase1 = await one<{ ok: boolean }>(`SELECT public.is_phase1_category_slug('languages') AS ok`);
    expect(phase1.ok).toBe(true);

    const offers = await queryRows<{ key: string; slugs: string[] }>(
      db,
      `SELECT key, ARRAY(SELECT jsonb_array_elements_text(value->'category_slugs')) AS slugs
         FROM public.settings WHERE key IN ('launch_commission', 'first_lesson_guarantee')`,
    );
    for (const o of offers) expect(o.slugs).toContain("languages");
  });

  it("keeps the new functions security definer with a pinned search_path", async () => {
    const rows = await queryRows<{ proname: string; definer: boolean; config: string[] | null }>(
      db,
      `SELECT p.proname, p.prosecdef AS definer, p.proconfig AS config
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('match_tutors_for_student', 'provider_set_teaching_audience')`,
    );
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.definer).toBe(true);
      expect((r.config ?? []).join(",")).toContain("search_path=public");
    }
    const anonSet = await tryAsAnon(
      db,
      `SELECT public.provider_set_teaching_audience(gen_random_uuid(), gen_random_uuid(), 'kids')`,
    );
    expect(anonSet.ok).toBe(false);
  });
});
