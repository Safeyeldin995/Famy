import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createMigrationReplayDb,
  readMigrationFile,
  replayAllMigrations,
  sanitizeMigrationForPglite,
} from "./migration-replay.harness";

// Issue #894 section C: submit and approval check the same requirement list.
const MIGRATION = "20261214120000_894_onboarding_requirements_aligned.sql";
const user = "00000000-0000-0000-0000-000000008941";
const provider = "00000000-0000-0000-0000-000000008942";
const service = "00000000-0000-0000-0000-000000008943";
const zone = "00000000-0000-0000-0000-000000008944";
let db: PGlite;

type Check = { ok: boolean; complete: boolean; errors: Record<string, string> };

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
    INSERT INTO public.provider_onboarding_details(provider_id,date_of_birth,accuracy_confirmed_at)
      VALUES ('${provider}','1990-01-01',now());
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
  expect(submit).toEqual({ ok: true, complete: true, errors: {} });
  expect(approve).toEqual({ ok: true, complete: true, errors: {} });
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

  it("photo and birth date stay approval-only (current apply flow does not collect them)", async () => {
    await db.exec(`UPDATE public.profiles SET avatar_url = NULL WHERE id = '${user}';
      UPDATE public.provider_onboarding_details SET date_of_birth = NULL WHERE provider_id = '${provider}';`);
    const { submit, approve } = await both();
    expect(submit).toEqual({ ok: true, complete: true, errors: {} });
    expect(approve.complete).toBe(false);
    expect(approve.errors.personal).toMatch(/profile_photo_required|personal_details_incomplete/);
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

it("approval requires an elder-care type; submit does not (apply does not ask it)", async () => {
  await db.exec(`UPDATE public.providers SET care_type = NULL WHERE id = '${provider}'`);
  const { submit, approve } = await both();
  expect(submit).toEqual({ ok: true, complete: true, errors: {} });
  expect(approve.complete).toBe(false);
  expect(approve.errors).toEqual({ elder_care: "elder_care_type_required" });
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
  expect(approve).toEqual({ ok: true, complete: true, errors: {} });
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

// A stale care_type = 'nurse' (it cannot be cleared) must not block a provider
// who no longer has an elder-care service selected.
describe("nursing rule follows the selected elder-care service", () => {
  const NURSING_MIGRATION = "20261214180000_nursing_rule_requires_elder_service.sql";
  const leaveElderCare = `UPDATE public.services SET category_id = (SELECT id FROM public.categories WHERE slug = 'tutoring') WHERE id = '${service}'`;

  it("nurse with no elder-care service and no nursing documents passes submit and approval", async () => {
    await db.exec(`UPDATE public.providers SET care_type = 'nurse' WHERE id = '${provider}'; ${leaveElderCare};`);
    const { submit, approve } = await both();
    expect(submit).toEqual({ ok: true, complete: true, errors: {} });
    expect(approve).toEqual({ ok: true, complete: true, errors: {} });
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
    expect(approve).toEqual({ ok: true, complete: true, errors: {} });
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
