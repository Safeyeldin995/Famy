import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createMigrationReplayDb,
  readMigrationFile,
  replayAllMigrations,
  sanitizeMigrationForPglite,
  grantAdminOnlyRole,
} from "./migration-replay.harness";

// Contract for public.provider_onboarding_requirements (20261217090000): the ONE
// provider-side requirement list. provider_onboarding_submittable (submit) and
// provider_onboarding_completion (approval) both return it, so every rule below
// must block submit and approval with the same error. A migration that redefines
// any of these functions must keep this file green.
const MIGRATION = "20261214120000_894_onboarding_requirements_aligned.sql";
const user = "00000000-0000-0000-0000-000000008941";
const provider = "00000000-0000-0000-0000-000000008942";
const service = "00000000-0000-0000-0000-000000008943";
const zone = "00000000-0000-0000-0000-000000008944";
let db: PGlite;

type Check = { ok: boolean; complete: boolean; errors: Record<string, string>; missing?: string[] };
const plain = (c: Check) => ({ ok: c.ok, complete: c.complete, errors: c.errors });

/** Non–elder-care service that does not require teaching rows (unlike tutoring/quran). */
const useBabysittingService = `UPDATE public.services SET category_id = (SELECT id FROM public.categories WHERE slug = 'babysitting'), provider_pricing_allowed = false WHERE id = '${service}';
    SELECT set_config('app.onboarding_internal_call','1',true);
    UPDATE public.providers SET max_children_per_booking = 2 WHERE id = '${provider}';
    INSERT INTO public.provider_age_group_capabilities(provider_id, age_group_code)
      SELECT '${provider}', code FROM public.child_age_groups WHERE is_active ORDER BY sort_order LIMIT 1;
    UPDATE public.provider_services SET price_override = NULL WHERE provider_id = '${provider}'`;

beforeAll(async () => {
  db = await createMigrationReplayDb();
  await replayAllMigrations(db);
  await db.exec(
    "ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb",
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});

/**
 * A provider that meets every rule of both functions: in person, one priced
 * service (not babysitting, so no babysitting details), one zone, ID front and
 * back, agreement, photo and birth date, elder-care type companion. No area
 * and no full address.
 */
beforeEach(async () => {
  await db.exec(`BEGIN;
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${user}', '{"signup_role":"provider","full_name":"Synthetic Applicant"}');
    UPDATE public.profiles SET phone = 'synthetic-phone', avatar_url = 'synthetic/avatar.jpg' WHERE id = '${user}';
    INSERT INTO public.providers(id,profile_id,hourly_rate,onboarding_status,offering_mode) VALUES ('${provider}','${user}',1,'DRAFT','in_person');
    INSERT INTO public.provider_onboarding_details(provider_id,date_of_birth,accuracy_confirmed_at,gender)
      VALUES ('${provider}','1990-01-01',now(),'female');
    INSERT INTO public.settings (key, value) VALUES ('elder_care_allow_companions', 'true'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    INSERT INTO public.services(id,category_id,slug,name_en,name_ar,provider_pricing_allowed,minimum_price,maximum_price)
      SELECT '${service}',id,'synthetic-894-service','Synthetic service','خدمة تجريبية',true,100,500 FROM public.categories WHERE slug='elderly-care';
    INSERT INTO public.provider_services(provider_id,service_id,status,price_override) VALUES ('${provider}','${service}','pending',150);
    INSERT INTO public.zones(id,name_en,name_ar,center_lat,center_lng,radius_km) VALUES ('${zone}','Synthetic zone','منطقة تجريبية',30,31,5);
    INSERT INTO public.zone_providers(provider_id,zone_id) VALUES ('${provider}','${zone}');
    INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES ('${provider}','id_card_front','synthetic/front.jpg'), ('${provider}','id_card_back','synthetic/back.jpg');
    UPDATE public.providers SET care_type = 'companion' WHERE id = '${provider}';
  `);
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});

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

it("the complete fixture passes both checks", async () => {
  const { submit, approve } = await both();
  expect(plain(submit)).toEqual({ ok: true, complete: true, errors: {} });
  expect(plain(approve)).toEqual({ ok: true, complete: true, errors: {} });
});

describe("aligned list: each shared rule fails submit and approval with the same error", () => {
  const cases: Array<[string, string, Record<string, string>]> = [
    [
      "name",
      `UPDATE public.profiles SET full_name = '' WHERE id = '${user}'`,
      { personal: "legal_name_required" },
    ],
    [
      "phone",
      `UPDATE public.profiles SET phone = NULL WHERE id = '${user}'`,
      { personal: "phone_required" },
    ],
    [
      "service",
      `DELETE FROM public.provider_services WHERE provider_id = '${provider}'`,
      { services: "service_required" },
    ],
    [
      "price outside the companion range",
      `UPDATE public.settings SET value = '{"min": 100, "max": 120}'::jsonb WHERE key = 'elder_care_companion_price_range'`,
      { services: "provider_price_invalid" },
    ],
    [
      "zones when in person",
      `DELETE FROM public.zone_providers WHERE provider_id = '${provider}'`,
      { coverage: "zone_required" },
    ],
    [
      "governorate when online",
      `UPDATE public.providers SET offering_mode = 'online' WHERE id = '${provider}'; UPDATE public.provider_services SET online_price_override = 150 WHERE provider_id = '${provider}'`,
      { location: "governorate_required" },
    ],
    [
      "ID front",
      `DELETE FROM public.provider_documents WHERE provider_id = '${provider}' AND type = 'id_card_front'`,
      { documents: "national_id_required" },
    ],
    [
      "ID back",
      `DELETE FROM public.provider_documents WHERE provider_id = '${provider}' AND type = 'id_card_back'`,
      { documents: "national_id_required" },
    ],
    [
      "agreement",
      `UPDATE public.provider_onboarding_details SET accuracy_confirmed_at = NULL WHERE provider_id = '${provider}'`,
      { review: "accuracy_confirmation_required" },
    ],
    [
      "nursing documents for a nurse",
      `UPDATE public.providers SET care_type = 'nurse' WHERE id = '${provider}'`,
      { nursing: "nursing_documents_required" },
    ],
  ];
  it.each(cases)("%s", async (_label, breakSql, expected) => {
    await db.exec(breakSql);
    const { submit, approve } = await both();
    expect(submit.complete).toBe(false);
    expect(approve.complete).toBe(false);
    expect(submit.errors).toEqual(expected);
    expect(approve.errors).toEqual(expected);
  });

  it("governorate from either store satisfies the online rule in both", async () => {
    await db.exec(`UPDATE public.providers SET offering_mode = 'online', governorate = 'cairo' WHERE id = '${provider}';
      UPDATE public.provider_services SET online_price_override = 150 WHERE provider_id = '${provider}';
      DELETE FROM public.zone_providers WHERE provider_id = '${provider}';`);
    let r = await both();
    expect(r.submit.errors).toEqual({});
    expect(r.approve.errors).toEqual({});
    await db.exec(`UPDATE public.providers SET governorate = NULL WHERE id = '${provider}';
      UPDATE public.provider_onboarding_details SET governorate = 'giza' WHERE provider_id = '${provider}';`);
    r = await both();
    expect(r.submit.errors).toEqual({});
    expect(r.approve.errors).toEqual({});
  });

  it("photo: both block with profile_photo_required", async () => {
    await db.exec(`UPDATE public.profiles SET avatar_url = NULL WHERE id = '${user}'`);
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({ personal: "profile_photo_required" });
    expect(approve.errors).toEqual(submit.errors);
    expect(submit.missing).toEqual(["profile_photo_required"]);
  });
  it("birth date: both block with personal_details_incomplete", async () => {
    await db.exec(`UPDATE public.provider_onboarding_details SET date_of_birth = NULL WHERE provider_id = '${provider}'`);
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({ personal: "personal_details_incomplete" });
    expect(approve.errors).toEqual(submit.errors);
  });
  it("negative experience: both block with experience_incomplete", async () => {
    await db.exec(`SELECT set_config('app.onboarding_internal_call','1',true); UPDATE public.providers SET years_experience = -1 WHERE id = '${provider}'`);
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({ experience: "experience_incomplete" });
    expect(approve.errors).toEqual(submit.errors);
  });
  it("duplicate reference phones: both block", async () => {
    await db.exec(`INSERT INTO public.provider_references(provider_id,full_name,relationship,phone,sort_order)
      VALUES ('${provider}','A','friend','01011111111',1), ('${provider}','B','friend','01011111111',2)`);
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({ references: "duplicate_reference_phones" });
    expect(approve.errors).toEqual(submit.errors);
  });
  it.each([
    ["no max children and no age group", "", false],
    ["max children only", "max", false],
    ["age group only", "age", false],
    ["max children and an age group", "both", true],
  ])("babysitting details (%s): submit and approval agree", async (_label, has, complete) => {
    await db.exec(`UPDATE public.services SET category_id = (SELECT id FROM public.categories WHERE slug = 'babysitting'), provider_pricing_allowed = false WHERE id = '${service}'`);
    if (has === "max" || has === "both")
      await db.exec(`SELECT set_config('app.onboarding_internal_call','1',true); UPDATE public.providers SET max_children_per_booking = 2 WHERE id = '${provider}'`);
    if (has === "age" || has === "both")
      await db.exec(`INSERT INTO public.provider_age_group_capabilities(provider_id, age_group_code) SELECT '${provider}', code FROM public.child_age_groups WHERE is_active ORDER BY sort_order LIMIT 1`);
    const { submit, approve } = await both();
    expect(submit.complete).toBe(complete);
    expect(approve.complete).toBe(complete);
    expect(submit.errors).toEqual(complete ? {} : { experience: "babysitting_details_required" });
    expect(approve.errors).toEqual(submit.errors);
  });
});

describe("nursing documents only for nurses", () => {
  it("a companion is complete without nursing documents", async () => {
    await db.exec(`UPDATE public.providers SET care_type = 'companion' WHERE id = '${provider}'`);
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({});
    expect(approve.errors).toEqual({});
  });

  it("a nurse needs both nursing documents, then is complete", async () => {
    await db.exec(`UPDATE public.providers SET care_type = 'nurse' WHERE id = '${provider}';
      INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES ('${provider}','nursing_syndicate_card','synthetic/syndicate.jpg');`);
    let r = await both();
    expect(r.submit.errors).toEqual({ nursing: "nursing_documents_required" });
    expect(r.approve.errors).toEqual({ nursing: "nursing_documents_required" });
    await db.exec(
      `INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES ('${provider}','nursing_qualification','synthetic/qualification.jpg');`,
    );
    r = await both();
    expect(r.submit.errors).toEqual({});
    expect(r.approve.errors).toEqual({});
  });
});

it("a refused submit returns every missing item, also two from the same section", async () => {
  await db.exec(`UPDATE public.profiles SET avatar_url = NULL WHERE id = '${user}';
    UPDATE public.provider_onboarding_details SET date_of_birth = NULL WHERE provider_id = '${provider}'`);
  const [{ result }] = await asUser<{
    result: { ok: boolean; errors: Record<string, string>; missing: string[] };
  }>("SELECT public.provider_submit_onboarding() AS result");
  expect(result.ok).toBe(false);
  // errors keeps one code per section; missing has both.
  expect(Object.keys(result.errors)).toEqual(["personal"]);
  expect(result.missing).toEqual(["personal_details_incomplete", "profile_photo_required"]);
});
it("a provider-priced service without its own price blocks both (hourly_rate is a placeholder)", async () => {
  await db.exec(`UPDATE public.provider_services SET price_override = NULL WHERE provider_id = '${provider}'`);
  const { submit, approve } = await both();
  expect(submit.errors).toEqual({ services: "provider_price_invalid" });
  expect(approve.errors).toEqual(submit.errors);
});
it("elder-care gender: both block with gender_required", async () => {
  await db.exec(`UPDATE public.provider_onboarding_details SET gender = NULL WHERE provider_id = '${provider}'`);
  const { submit, approve } = await both();
  expect(submit.errors).toEqual({ gender: "gender_required" });
  expect(approve.errors).toEqual(submit.errors);
});
it("elder-care companion while companions are off: both block", async () => {
  await db.exec(`UPDATE public.settings SET value = 'false'::jsonb WHERE key = 'elder_care_allow_companions'`);
  const { submit, approve } = await both();
  expect(submit.errors).toEqual({ elder_care: "elder_care_companion_unavailable" });
  expect(approve.errors).toEqual(submit.errors);
});
it("gender is not required without an elder-care service", async () => {
  await db.exec(`UPDATE public.provider_onboarding_details SET gender = NULL WHERE provider_id = '${provider}';
    UPDATE public.providers SET care_type = NULL WHERE id = '${provider}'; ${useBabysittingService}`);
  const { submit, approve } = await both();
  expect(submit.errors).toEqual({});
  expect(approve.errors).toEqual({});
});
it("elder-care type: both block with elder_care_type_required", async () => {
  await db.exec(`UPDATE public.providers SET care_type = NULL WHERE id = '${provider}'`);
  const { submit, approve } = await both();
  expect(submit.errors).toEqual({ elder_care: "elder_care_type_required" });
  expect(approve.errors).toEqual(submit.errors);
});

it("mode both returns zone_required and governorate_required together", async () => {
  await db.exec(`UPDATE public.providers SET offering_mode = 'both' WHERE id = '${provider}';
    DELETE FROM public.zone_providers WHERE provider_id = '${provider}';`);
  const { submit, approve } = await both();
  const expected = { coverage: "zone_required", location: "governorate_required" };
  expect(submit.errors).toEqual(expected);
  expect(approve.errors).toEqual(expected);
});

it("area and full address are not required for approval", async () => {
  const { rows } = await db.query(
    `SELECT area, full_address FROM public.provider_onboarding_details WHERE provider_id='${provider}'`,
  );
  expect(rows).toEqual([{ area: null, full_address: null }]);
  const { approve } = await both();
  expect(plain(approve)).toEqual({ ok: true, complete: true, errors: {} });
});

it("re-running the migration keeps SUBMITTED and UNDER_REVIEW providers in place", async () => {
  await setStatus("SUBMITTED");
  // An incomplete SUBMITTED applicant (no photo) must not be bounced back.
  await db.exec(`UPDATE public.profiles SET avatar_url = NULL WHERE id = '${user}'`);
  const sql = sanitizeMigrationForPglite(readMigrationFile(MIGRATION));
  await db.exec(sql);
  let { rows } = await db.query(
    `SELECT onboarding_status FROM public.providers WHERE id='${provider}'`,
  );
  expect(rows).toEqual([{ onboarding_status: "SUBMITTED" }]);

  await setStatus("UNDER_REVIEW");
  await db.exec(sql);
  ({ rows } = await db.query(
    `SELECT onboarding_status FROM public.providers WHERE id='${provider}'`,
  ));
  expect(rows).toEqual([{ onboarding_status: "UNDER_REVIEW" }]);
});

it("keeps search_path and grants on both functions", async () => {
  const { rows } = await db.query<{
    proname: string;
    config: string[];
    anon: boolean;
    auth: boolean;
  }>(
    `SELECT p.proname, p.proconfig AS config,
            has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN ('provider_onboarding_submittable','provider_onboarding_completion')
     ORDER BY p.proname`,
  );
  expect(rows).toEqual([
    {
      proname: "provider_onboarding_completion",
      config: ["search_path=public"],
      anon: false,
      auth: true,
    },
    {
      proname: "provider_onboarding_submittable",
      config: ["search_path=public"],
      anon: false,
      auth: true,
    },
  ]);
});

it("lesson service without a teaching row: both block with teaching_required", async () => {
  await db.exec(`UPDATE public.services SET category_id = (SELECT id FROM public.categories WHERE slug = 'tutoring') WHERE id = '${service}'`);
  const { submit, approve } = await both();
  expect(submit.complete).toBe(false);
  expect(approve.complete).toBe(false);
  expect(submit.errors).toEqual({ teaching: "teaching_required" });
  expect(approve.errors).toEqual(submit.errors);
});

// A stale care_type = 'nurse' (it cannot be cleared) must not block a provider
// who no longer has an elder-care service selected.
describe("nursing rule follows the selected elder-care service", () => {
  const NURSING_MIGRATION = "20261214180000_nursing_rule_requires_elder_service.sql";
  const leaveElderCare = useBabysittingService;

  it("nurse with no elder-care service and no nursing documents passes submit and approval", async () => {
    await db.exec(`UPDATE public.providers SET care_type = 'nurse' WHERE id = '${provider}'; ${leaveElderCare};`);
    const { submit, approve } = await both();
    expect(plain(submit)).toEqual({ ok: true, complete: true, errors: {} });
    expect(plain(approve)).toEqual({ ok: true, complete: true, errors: {} });
  });

  it("nurse with an elder-care service and no nursing documents is blocked", async () => {
    await db.exec(`UPDATE public.providers SET care_type = 'nurse' WHERE id = '${provider}'`);
    const { submit, approve } = await both();
    expect(submit.complete).toBe(false);
    expect(approve.complete).toBe(false);
    expect(submit.errors).toEqual({ nursing: "nursing_documents_required" });
    expect(approve.errors).toEqual({ nursing: "nursing_documents_required" });
  });

  it("elder-care service with care_type NULL blocks approval", async () => {
    await db.exec(`UPDATE public.providers SET care_type = NULL WHERE id = '${provider}'`);
    const { approve } = await both();
    expect(approve.complete).toBe(false);
    expect(approve.errors).toEqual({ elder_care: "elder_care_type_required" });
  });

  it("care_type NULL without an elder-care service passes approval", async () => {
    await db.exec(`UPDATE public.providers SET care_type = NULL WHERE id = '${provider}'; ${leaveElderCare};`);
    const { approve } = await both();
    expect(plain(approve)).toEqual({ ok: true, complete: true, errors: {} });
  });

  it("re-running the migration keeps the rule and changes no data", async () => {
    await db.exec(`UPDATE public.providers SET care_type = 'nurse' WHERE id = '${provider}'; ${leaveElderCare};`);
    await db.exec(sanitizeMigrationForPglite(readMigrationFile(NURSING_MIGRATION)));
    const { rows } = await db.query(
      `SELECT care_type, onboarding_status FROM public.providers WHERE id='${provider}'`,
    );
    expect(rows).toEqual([{ care_type: "nurse", onboarding_status: "DRAFT" }]);
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({});
    expect(approve.errors).toEqual({});
  });
});

/**
 * The admin's own decisions before «اعتماد الطلب» (20261224100000): accept every
 * pending document, then every pending service, then every pending teaching
 * group, through the RPCs the review page calls. Run as the signed-in admin.
 */
const DECIDE_ALL_STATEMENTS = (providerId: string) => [
  `SELECT public.admin_review_provider_document(d.id, 'approved', NULL, NULL)
     FROM public.provider_documents d WHERE d.provider_id = '${providerId}' AND d.status = 'pending'`,
  `SELECT public.admin_set_provider_service_status(ps.id, 'approved', NULL)
     FROM public.provider_services ps WHERE ps.provider_id = '${providerId}' AND ps.status = 'pending'`,
  `SELECT public.admin_review_teaching_group(array_agg(c.id ORDER BY c.id), 'approved', NULL)
     FROM public.provider_teaching_capabilities c
    WHERE c.provider_id = '${providerId}' AND c.status = 'pending'
    GROUP BY c.service_id, c.subject_id, c.curriculum_id, c.session_duration_min, c.session_price`,
];
const DECIDE_ALL_SQL = (providerId: string) => DECIDE_ALL_STATEMENTS(providerId).join(";\n");

// admin_approve_provider_application_all (20261217090000, approval rule 20261224100000).
describe("approve-all applies every pending item of the application at once", () => {
  const admin = "00000000-0000-0000-0000-000000008945";
  const other = "00000000-0000-0000-0000-000000008946";
  const otherProvider = "00000000-0000-0000-0000-000000008947";
  const tutoring = "00000000-0000-0000-0000-000000008948";

  beforeEach(async () => {
    // An in-home babysitting application with its details, plus a teaching group.
    await db.exec(`
      UPDATE public.provider_services SET price_override = NULL WHERE service_id = '${service}';
      UPDATE public.services SET category_id = (SELECT id FROM public.categories WHERE slug = 'babysitting'), provider_pricing_allowed = false WHERE id = '${service}';
      SELECT set_config('app.onboarding_internal_call','1',true);
      UPDATE public.providers SET max_children_per_booking = 2 WHERE id = '${provider}';
      INSERT INTO public.provider_age_group_capabilities(provider_id, age_group_code) SELECT '${provider}', code FROM public.child_age_groups WHERE is_active ORDER BY sort_order LIMIT 1;
      INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${admin}', '{"full_name":"Synthetic Admin"}'),
        ('${other}', '{"signup_role":"provider","full_name":"Other Applicant"}');
      INSERT INTO public.providers(id,profile_id,hourly_rate,onboarding_status,offering_mode) VALUES ('${otherProvider}','${other}',1,'DRAFT','in_person');
      INSERT INTO public.provider_services(provider_id,service_id,status) VALUES ('${otherProvider}','${service}','pending');
      INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES ('${otherProvider}','id_card_front','synthetic/other-front.jpg');
      INSERT INTO public.services(id,category_id,slug,name_en,name_ar)
        SELECT '${tutoring}',id,'synthetic-894-tutoring','Synthetic tutoring','دروس تجريبية' FROM public.categories WHERE slug='tutoring';
      INSERT INTO public.provider_services(provider_id,service_id,status) VALUES ('${provider}','${tutoring}','pending');
      INSERT INTO public.provider_teaching_capabilities(provider_id,service_id,subject_id,curriculum_id,level_id,session_duration_min,session_price,status)
        SELECT '${provider}','${tutoring}',(SELECT id FROM public.teaching_subjects ORDER BY code LIMIT 1),
          (SELECT id FROM public.teaching_curricula ORDER BY code LIMIT 1),(SELECT id FROM public.teaching_levels ORDER BY code LIMIT 1),60,400,'pending';
    `);
    await grantAdminOnlyRole(db, admin);
    await setStatus("SUBMITTED");
  });

  async function asAdmin<T>(sql: string): Promise<T[]> {
    await db.exec("SAVEPOINT admin_call");
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [admin]);
      await db.query("SELECT set_config('request.jwt.claim.aal','aal2',true)");
      await db.query(
        "SELECT set_config('request.jwt.claims', json_build_object('sub',$1::text,'role','authenticated','aal','aal2')::text, true)",
        [admin],
      );
      await db.exec("SET LOCAL ROLE authenticated");
      const { rows } = await db.query<T>(sql);
      await db.exec("RESET ROLE; RELEASE SAVEPOINT admin_call");
      return rows;
    } catch (error) {
      await db.exec("ROLLBACK TO SAVEPOINT admin_call; RELEASE SAVEPOINT admin_call");
      throw error;
    } finally {
      await db.query("SELECT set_config('request.jwt.claim.sub','',true)");
    }
  }
  async function approveAll() {
    const rows = await asAdmin<{ r: Record<string, number> }>(
      `SELECT public.admin_approve_provider_application_all('${provider}') AS r`,
    );
    return rows[0].r;
  }
  /** What the review page does first: accept every pending item through its own RPC. */
  async function acceptEveryItem() {
    for (const statement of DECIDE_ALL_STATEMENTS(provider)) await asAdmin(statement);
  }

  async function statuses(providerId: string) {
    const q = async (sql: string) =>
      (await db.query<{ status: string }>(sql)).rows.map((r) => String(r.status)).sort();
    return {
      provider: (await db.query<{ s: string }>(`SELECT onboarding_status::text AS s FROM public.providers WHERE id='${providerId}'`)).rows[0].s,
      documents: await q(`SELECT status::text AS status FROM public.provider_documents WHERE provider_id='${providerId}'`),
      services: await q(`SELECT status::text AS status FROM public.provider_services WHERE provider_id='${providerId}'`),
      groups: await q(`SELECT status::text AS status FROM public.provider_teaching_capabilities WHERE provider_id='${providerId}'`),
    };
  }

  it("refuses while any item is pending and changes nothing (20261224100000)", async () => {
    await expect(approveAll()).rejects.toMatchObject({
      code: "23514",
      message: expect.stringMatching(/must be accepted or rejected before approval/),
      hint: "items_pending",
    });
    expect(await statuses(provider)).toEqual({
      provider: "SUBMITTED",
      documents: ["pending", "pending"],
      services: ["pending", "pending"],
      groups: ["pending"],
    });
  });

  it("approves the provider once the admin has accepted every item", async () => {
    await acceptEveryItem();
    const result = await approveAll();
    expect(result).toEqual({ approved_documents: 0, approved_services: 0, approved_teaching_groups: 0 });
    expect(await statuses(provider)).toEqual({
      provider: "APPROVED",
      documents: ["approved", "approved"],
      services: ["approved", "approved"],
      groups: ["approved"],
    });
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.provider_onboarding_events WHERE provider_id='${provider}' AND action='document_approved'`,
    );
    expect(rows[0].n).toBe(2);
  });

  it("approves nothing the provider did not submit", async () => {
    await acceptEveryItem();
    await approveAll();
    expect(await statuses(otherProvider)).toEqual({
      provider: "DRAFT",
      documents: ["pending"],
      services: ["pending"],
      groups: [],
    });
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.provider_services WHERE provider_id='${provider}'`,
    );
    expect(rows[0].n).toBe(2);
  });

  it("refuses with onboarding_incomplete and changes nothing when a provider-side item is missing", async () => {
    await db.exec(`UPDATE public.profiles SET avatar_url = NULL WHERE id = '${user}'`);
    await expect(approveAll()).rejects.toMatchObject({
      code: "23514",
      message: expect.stringMatching(/Application is incomplete/),
      detail: expect.stringContaining("profile_photo_required"),
    });
    expect(await statuses(provider)).toEqual({
      provider: "SUBMITTED",
      documents: ["pending", "pending"],
      services: ["pending", "pending"],
      groups: ["pending"],
    });
  });
});

// #919: approving an elder-care service runs the nurse-verification trigger
// (PROVIDER_SERVICE_INELIGIBLE). approve-all must either pass or name the
// missing provider-side item, never surface that raw error.
describe("approve-all on an elder-care applicant", () => {
  const admin = "00000000-0000-0000-0000-000000008949";
  beforeEach(async () => {
    await db.exec(`INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${admin}', '{"full_name":"Synthetic Admin"}')`);
    await grantAdminOnlyRole(db, admin);
    await setStatus("SUBMITTED");
  });
  async function approveAll() {
    await db.exec("SAVEPOINT admin_call");
    try {
      await db.query(
        "SELECT set_config('request.jwt.claims', json_build_object('sub',$1::text,'role','authenticated','aal','aal2')::text, true), set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.aal','aal2',true)",
        [admin],
      );
      await db.exec("SET LOCAL ROLE authenticated");
      const { rows } = await db.query<{ r: Record<string, number> }>(
        `SELECT public.admin_approve_provider_application_all('${provider}') AS r`,
      );
      await db.exec("RESET ROLE; RELEASE SAVEPOINT admin_call");
      return rows[0].r;
    } catch (error) {
      await db.exec("ROLLBACK TO SAVEPOINT admin_call; RELEASE SAVEPOINT admin_call");
      throw error;
    } finally {
      await db.query("SELECT set_config('request.jwt.claim.sub','',true)");
    }
  }
  it("a complete companion applicant (with gender) is approved with the service", async () => {
    // The admin accepts the documents, then the service (its nurse check reads the documents).
    await db.exec("SAVEPOINT decide");
    await db.query(
      "SELECT set_config('request.jwt.claims', json_build_object('sub',$1::text,'role','authenticated','aal','aal2')::text, true), set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.aal','aal2',true)",
      [admin],
    );
    await db.exec("SET LOCAL ROLE authenticated");
    await db.exec(DECIDE_ALL_SQL(provider));
    await db.exec("RESET ROLE; RELEASE SAVEPOINT decide");
    expect(await approveAll()).toEqual({ approved_documents: 0, approved_services: 0, approved_teaching_groups: 0 });
    const { rows } = await db.query<{ p: string; s: string }>(
      `SELECT p.onboarding_status::text AS p, ps.status::text AS s FROM public.providers p
       JOIN public.provider_services ps ON ps.provider_id = p.id WHERE p.id = '${provider}'`,
    );
    expect(rows).toEqual([{ p: "APPROVED", s: "approved" }]);
  });
  it("a rejected nursing document is a missing item, never PROVIDER_SERVICE_INELIGIBLE", async () => {
    await setStatus("DRAFT");
    await db.exec(`UPDATE public.providers SET care_type = 'nurse' WHERE id = '${provider}';
      INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES
        ('${provider}','nursing_syndicate_card','synthetic/syndicate.jpg'),
        ('${provider}','nursing_qualification','synthetic/qualification.jpg');
      SELECT set_config('request.jwt.claim.sub','${admin}',true);
      UPDATE public.provider_documents SET status = 'rejected', rejected_reason = 'unclear'
        WHERE provider_id = '${provider}' AND type = 'nursing_qualification';
      SELECT set_config('request.jwt.claim.sub','',true);`);
    await setStatus("SUBMITTED");
    const { submit, approve } = await both();
    expect(submit.errors).toEqual({ nursing: "nursing_documents_required" });
    expect(approve.errors).toEqual(submit.errors);
    const error = await approveAll().then(
      () => null,
      (e: { message: string; detail?: string; code?: string }) => e,
    );
    expect(error?.code).toBe("23514");
    expect(error?.message).not.toMatch(/PROVIDER_SERVICE_INELIGIBLE/);
    expect(error?.detail).toContain("nursing_documents_required");
  });
  it("without a gender it names the missing item instead of PROVIDER_SERVICE_INELIGIBLE", async () => {
    await db.exec(`UPDATE public.provider_onboarding_details SET gender = NULL WHERE provider_id = '${provider}'`);
    const error = await approveAll().then(
      () => null,
      (e: { message: string; detail?: string; code?: string }) => e,
    );
    expect(error?.code).toBe("23514");
    expect(error?.message).toMatch(/Application is incomplete/);
    expect(error?.message).not.toMatch(/PROVIDER_SERVICE_INELIGIBLE/);
    expect(error?.detail).toContain("gender_required");
  });
});

// provider_save_onboarding_section('experience') is key-based (20261217090000):
// a partial save keeps the other fields; an explicit null or empty value clears them.
describe("experience section saves only the keys it is sent", () => {
  async function save(payload: Record<string, unknown>) {
    await asUser(
      `SELECT public.provider_save_onboarding_section('experience', '${JSON.stringify(payload)}'::jsonb) AS result`,
    );
  }
  async function current() {
    const { rows } = await db.query<{ previous_work: string | null; languages: string[] | null }>(
      `SELECT d.previous_work, p.languages FROM public.providers p
       JOIN public.provider_onboarding_details d ON d.provider_id = p.id WHERE p.id = '${provider}'`,
    );
    return rows[0];
  }
  beforeEach(async () => {
    await save({ previous_work: "Synthetic previous work", languages: ["ar", "en"] });
  });
  it("a partial save (max children only) keeps previous_work and languages", async () => {
    await save({ max_children_per_booking: 2 });
    expect(await current()).toEqual({ previous_work: "Synthetic previous work", languages: ["ar", "en"] });
  });
  it("an explicit null clears previous_work and languages", async () => {
    await save({ previous_work: null, languages: null });
    expect(await current()).toEqual({ previous_work: null, languages: [] });
  });
  it("an empty value clears previous_work and languages", async () => {
    await save({ previous_work: "", languages: [] });
    expect(await current()).toEqual({ previous_work: null, languages: [] });
  });
});
