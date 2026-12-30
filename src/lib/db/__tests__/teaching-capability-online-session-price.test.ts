import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
} from "./provider-lifecycle.harness";

// Issue #1093: stored online_session_price is what create_booking and match_tutors use.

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

async function seedLanguageCapability(atHome: number, online: number | null) {
  await seedDraftProvider(db);
  const service = (
    await one<{ id: string }>(`SELECT id FROM public.services WHERE slug = 'language-learning' LIMIT 1`)
  ).id;
  const taxonomy = await one<{ subject: string; curriculum: string; level: string }>(
    `SELECT
       (SELECT id FROM public.teaching_subjects WHERE code = 'lang_english') AS subject,
       (SELECT id FROM public.teaching_curricula WHERE code = 'na') AS curriculum,
       (SELECT id FROM public.teaching_levels WHERE code = 'skill_beginner') AS level`,
  );
  const capId = (
    await one<{ id: string }>(
      `INSERT INTO public.provider_teaching_capabilities (
         provider_id, service_id, subject_id, curriculum_id, level_id,
         session_duration_min, session_price, online_session_price, status,
         learner_audience, learner_audience_confirmed
       ) VALUES ($1, $2, $3, $4, $5, 60, $6, $7, 'approved', 'all', true)
       RETURNING id`,
      [IDS.provider, service, taxonomy.subject, taxonomy.curriculum, taxonomy.level, atHome, online],
    )
  ).id;
  return { capId, atHome, online };
}

describe("teaching capability online session price (#1093)", () => {
  it("uses COALESCE(online_session_price, session_price) for online mode in SQL", async () => {
    const { capId, atHome, online } = await seedLanguageCapability(400, 250);
    const priced = await one<{ online_price: string; in_person: string }>(
      `SELECT
         CASE WHEN 'online' = 'online'
           THEN COALESCE(online_session_price, session_price::numeric)
           ELSE session_price::numeric
         END AS online_price,
         session_price::numeric AS in_person
       FROM public.provider_teaching_capabilities
       WHERE id = $1`,
      [capId],
    );
    expect(Number(priced.online_price)).toBe(online);
    expect(Number(priced.in_person)).toBe(atHome);
  });

  it("falls back to at-home price when online_session_price is null", async () => {
    const { capId, atHome } = await seedLanguageCapability(400, null);
    const priced = await one<{ online_price: string }>(
      `SELECT COALESCE(online_session_price, session_price::numeric) AS online_price
         FROM public.provider_teaching_capabilities WHERE id = $1`,
      [capId],
    );
    expect(Number(priced.online_price)).toBe(atHome);
  });

  it("allows online price above at-home in storage", async () => {
    const { capId } = await seedLanguageCapability(400, 500);
    const priced = await one<{ online_price: string }>(
      `SELECT COALESCE(online_session_price, session_price::numeric) AS online_price
         FROM public.provider_teaching_capabilities WHERE id = $1`,
      [capId],
    );
    expect(Number(priced.online_price)).toBe(500);
  });
});