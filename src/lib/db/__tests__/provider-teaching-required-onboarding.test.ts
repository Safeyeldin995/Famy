import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createMigrationReplayDb,
  grantAdminOnlyRole,
  replayAllMigrations,
} from "./migration-replay.harness";

const user = "00000000-0000-0000-0000-000000010731";
const admin = "00000000-0000-0000-0000-000000010732";
const provider = "00000000-0000-0000-0000-000000010733";
const elderService = "00000000-0000-0000-0000-000000010735";
const zone = "00000000-0000-0000-0000-000000010736";

let db: PGlite;
let quranService = "";
let subject = "";
let curriculum = "";
let level = "";

beforeAll(async () => {
  db = await createMigrationReplayDb();
  await replayAllMigrations(db);
  await db.exec(
    "ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb",
  );
  curriculum = (await db.query<{ id: string }>("SELECT id FROM teaching_curricula WHERE code='na'"))
    .rows[0].id;
}, 30000);

afterAll(async () => {
  await db?.close();
});

async function seedLessonProvider() {
  quranService = (
    await db.query<{ id: string }>(
      `INSERT INTO public.services(
         id,category_id,slug,name_en,name_ar,provider_pricing_allowed,minimum_price,maximum_price,online_allowed,allowed_session_durations)
       SELECT gen_random_uuid(), id, 'quran-lessons', 'Quran lessons', 'دروس قرآن', false, 100, 800, true, ARRAY[60,90,120]::int[]
       FROM public.categories WHERE slug = 'quran'
       ON CONFLICT (slug) DO UPDATE SET is_active = true, allowed_session_durations = EXCLUDED.allowed_session_durations
       RETURNING id`,
    )
  ).rows[0].id;
  subject = (
    await db.query<{ id: string }>(
      `INSERT INTO public.teaching_subject_services(subject_id, service_id)
       SELECT ts.id, $1::uuid FROM public.teaching_subjects ts
       WHERE ts.code LIKE 'quran%' OR ts.code = 'quran'
       LIMIT 1
       ON CONFLICT DO NOTHING
       RETURNING subject_id AS id`,
      [quranService],
    )
  ).rows[0]?.id;
  if (!subject) {
    subject = (
      await db.query<{ id: string }>(`SELECT ts.id FROM public.teaching_subjects ts LIMIT 1`)
    ).rows[0].id;
    await db.query(
      `INSERT INTO public.teaching_subject_services(subject_id, service_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [subject, quranService],
    );
  }
  await db.query(
    `INSERT INTO public.service_teaching_levels(service_id, level_id)
     SELECT $1::uuid, tl.id FROM public.teaching_levels tl WHERE tl.is_active
     ON CONFLICT DO NOTHING`,
    [quranService],
  );
  level = (
    await db.query<{ id: string }>(
      `SELECT level_id AS id FROM public.service_teaching_levels WHERE service_id = $1 LIMIT 1`,
      [quranService],
    )
  ).rows[0].id;

  await db.exec(`INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${user}', '{"signup_role":"provider","full_name":"Synthetic Quran Tutor"}');
    UPDATE public.profiles SET phone = 'synthetic-phone', avatar_url = 'synthetic/avatar.jpg' WHERE id = '${user}';
    INSERT INTO public.providers(id,profile_id,hourly_rate,onboarding_status,offering_mode,governorate)
      VALUES ('${provider}','${user}',1,'DRAFT','online','giza');
    INSERT INTO public.provider_onboarding_details(provider_id,date_of_birth,accuracy_confirmed_at,governorate)
      VALUES ('${provider}','1990-01-01',now(),'giza');
    INSERT INTO public.settings (key, value) VALUES ('elder_care_allow_companions', 'true'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    INSERT INTO public.provider_services(provider_id,service_id,status) VALUES ('${provider}','${quranService}','pending');
    INSERT INTO public.services(id,category_id,slug,name_en,name_ar,provider_pricing_allowed,minimum_price,maximum_price)
      SELECT '${elderService}',id,'synthetic-elder-1073','Synthetic elder','رعاية تجريبية',true,100,500 FROM public.categories WHERE slug='elderly-care';
    INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES
      ('${provider}','id_card_front','synthetic/front.jpg'),
      ('${provider}','id_card_back','synthetic/back.jpg');
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${admin}', '{"full_name":"Synthetic Admin"}') ON CONFLICT DO NOTHING;`);
  await grantAdminOnlyRole(db, admin);
}

beforeEach(async () => {
  await db.exec("BEGIN");
  await seedLessonProvider();
});

afterEach(async () => {
  await db.exec("ROLLBACK");
});

type Check = { ok: boolean; complete: boolean; errors: Record<string, string>; missing?: string[] };

async function asUser<T>(sql: string): Promise<T[]> {
  await db.exec("SAVEPOINT user_call");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
    await db.exec("SET LOCAL ROLE authenticated");
    const result = await db.query<T>(sql);
    await db.exec("RESET ROLE; RELEASE SAVEPOINT user_call");
    await db.query("SELECT set_config('request.jwt.claim.sub','',true)");
    return result.rows;
  } catch (error) {
    await db.exec("ROLLBACK TO SAVEPOINT user_call; RELEASE SAVEPOINT user_call");
    throw error;
  }
}

async function both(): Promise<{ submit: Check; approve: Check }> {
  const [row] = await asUser<{ submit: Check; approve: Check }>(
    `SELECT public.provider_onboarding_submittable('${provider}') AS submit,
            public.provider_onboarding_completion('${provider}') AS approve`,
  );
  return row;
}

async function setStatus(status: string) {
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition','1',true);
    UPDATE public.providers SET onboarding_status='${status}' WHERE id='${provider}';
    SELECT set_config('app.onboarding_status_transition','',true);
  `);
}

async function addTeachingRow() {
  await db.query(
    `INSERT INTO public.provider_teaching_capabilities(
       provider_id, service_id, subject_id, curriculum_id, level_id, session_duration_min, session_price, status)
     VALUES ($1, $2, $3, $4, $5, 60, 400, 'pending')`,
    [provider, quranService, subject, curriculum, level],
  );
}

describe("teaching_required on onboarding (#1073)", () => {
  it("blocks submit and approval without a teaching row for a quran service", async () => {
    const { submit, approve } = await both();
    expect(submit.complete).toBe(false);
    expect(approve.complete).toBe(false);
    expect(submit.errors).toEqual({ teaching: "teaching_required" });
    expect(approve.errors).toEqual({ teaching: "teaching_required" });
    expect(submit.missing).toContain("teaching_required");
  });

  it("passes submit and approval with a valid teaching row", async () => {
    await addTeachingRow();
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({});
    expect(approve.errors).toEqual({});
    expect(submit.complete).toBe(true);
    expect(approve.complete).toBe(true);
  });

  it("does not require teaching rows for elder-care only", async () => {
    await db.exec(`DELETE FROM public.provider_services WHERE service_id = '${quranService}';
      UPDATE public.providers SET offering_mode = 'in_person', governorate = NULL WHERE id = '${provider}';
      UPDATE public.provider_onboarding_details SET governorate = 'cairo' WHERE provider_id = '${provider}';
      INSERT INTO public.provider_services(provider_id,service_id,status,price_override) VALUES ('${provider}','${elderService}','pending',150);
      INSERT INTO public.zones(id,name_en,name_ar,center_lat,center_lng,radius_km) VALUES ('${zone}','Synthetic zone','منطقة تجريبية',30,31,5);
      INSERT INTO public.zone_providers(provider_id,zone_id) VALUES ('${provider}','${zone}');
      UPDATE public.providers SET care_type = 'companion' WHERE id = '${provider}';
      UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = '${provider}';`);
    const { submit, approve } = await both();
    expect(submit.missing ?? []).not.toContain("teaching_required");
    expect(submit.complete).toBe(true);
    expect(approve.complete).toBe(true);
  });

  it("refuses provider_submit_onboarding without teaching data", async () => {
    const [{ result }] = await asUser<{ result: { ok: boolean; missing: string[] } }>(
      "SELECT public.provider_submit_onboarding() AS result",
    );
    expect(result.ok).toBe(false);
    expect(result.missing).toContain("teaching_required");
  });
});

describe("quran online path: apply, approve, customer discovery", () => {
  it("lets a different customer find an approved online quran tutor after a real submit", async () => {
    await addTeachingRow();
    await db.exec(`INSERT INTO public.availability_rules(provider_id, weekday, start_time, end_time)
      SELECT '${provider}', g, '08:00', '20:00' FROM generate_series(0, 6) g;`);
    const [{ result: submit }] = await asUser<{ result: { ok: boolean } }>(
      "SELECT public.provider_submit_onboarding() AS result",
    );
    expect(submit.ok).toBe(true);
    await db.exec(`SAVEPOINT admin_call;
      SELECT set_config('request.jwt.claim.sub','${admin}',true);
      SELECT set_config('request.jwt.claim.aal','aal2',true);
      SET LOCAL ROLE authenticated;
      SELECT public.admin_review_provider_document(d.id, 'approved', NULL, NULL)
        FROM public.provider_documents d WHERE d.provider_id = '${provider}';
      SELECT public.admin_set_provider_service_status(ps.id, 'approved', NULL)
        FROM public.provider_services ps WHERE ps.provider_id = '${provider}';
      SELECT public.admin_review_teaching_group(array_agg(c.id), 'approved', NULL)
        FROM public.provider_teaching_capabilities c WHERE c.provider_id = '${provider}';
      SELECT public.admin_provider_onboarding_action('${provider}', 'approve', NULL, NULL, NULL);
      RESET ROLE; RELEASE SAVEPOINT admin_call;`);
    const customer = "00000000-0000-0000-0000-000000010734";
    await db.exec(`INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${customer}', '{"signup_role":"customer"}')
      ON CONFLICT DO NOTHING;`);
  await db.exec("SAVEPOINT cust");
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [customer]);
    await db.exec("SET LOCAL ROLE authenticated");
    const { rows: found } = await db.query<{ id: string }>(
      `SELECT id FROM public.guest_search_online_tutors($1::uuid) WHERE id = $2`,
      [quranService, provider],
    );
    await db.exec("RESET ROLE; RELEASE SAVEPOINT cust");
    expect(found.length).toBe(1);
    const bookable = (
      await db.query<{ ok: boolean }>(
        `SELECT public.provider_has_customer_bookable_service($1::uuid) AS ok`,
        [provider],
      )
    ).rows[0].ok;
    expect(bookable).toBe(true);
  });
});
