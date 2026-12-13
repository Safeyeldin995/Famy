import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createMigrationReplayDb,
  grantAdminOnlyRole,
  replayAllMigrations,
} from "./migration-replay.harness";

// PO decision (December 2026): references and work experience are optional.
const user = "00000000-0000-0000-0000-000000001461";
const admin = "00000000-0000-0000-0000-000000001462";
const provider = "00000000-0000-0000-0000-000000001463";
const service = "00000000-0000-0000-0000-000000001464";
const zone = "00000000-0000-0000-0000-000000001465";
let db: PGlite;

type Completion = { result: { ok: boolean; complete: boolean; errors: Record<string, string> } };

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
beforeEach(async () => {
  await db.exec(`BEGIN;
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${user}', '{"signup_role":"provider","full_name":"Synthetic Applicant"}'), ('${admin}', '{}');
    UPDATE public.profiles SET phone = 'synthetic-phone', avatar_url = 'synthetic/avatar.jpg' WHERE id = '${user}';
    INSERT INTO public.providers(id,profile_id,hourly_rate,onboarding_status) VALUES ('${provider}','${user}',1,'DRAFT');
    INSERT INTO public.provider_onboarding_details(provider_id,date_of_birth,governorate,area,full_address,accuracy_confirmed_at)
      VALUES ('${provider}','1990-01-01','Synthetic','Synthetic','Synthetic address',now());
    INSERT INTO public.services(id,category_id,slug,name_en,name_ar,provider_pricing_allowed,minimum_price,maximum_price)
      SELECT '${service}',id,'synthetic-optional-refs-service','Synthetic service','خدمة تجريبية',true,100,500 FROM public.categories WHERE slug='babysitting';
    INSERT INTO public.provider_services(provider_id,service_id,status,price_override) VALUES ('${provider}','${service}','pending',250);
    INSERT INTO public.zones(id,name_en,name_ar,center_lat,center_lng,radius_km) VALUES ('${zone}','Synthetic zone','منطقة تجريبية',30,31,5);
    INSERT INTO public.zone_providers(provider_id,zone_id) VALUES ('${provider}','${zone}');
    INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES ('${provider}','id_card_front','synthetic/front.jpg'), ('${provider}','id_card_back','synthetic/back.jpg');
  `);
  await grantAdminOnlyRole(db, admin);
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});

async function asUser<T = Completion>(sql: string, values: unknown[] = [], uid = user) {
  await db.exec("SAVEPOINT user_call");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await db.exec("SET LOCAL ROLE authenticated");
    const result = await db.query<T>(sql, values);
    await db.exec("RESET ROLE; RELEASE SAVEPOINT user_call");
    await db.query("SELECT set_config('request.jwt.claim.sub','',true)");
    return result.rows;
  } catch (error) {
    await db.exec("ROLLBACK TO SAVEPOINT user_call; RELEASE SAVEPOINT user_call");
    throw error;
  }
}

async function completion() {
  return (await asUser(`SELECT public.provider_onboarding_completion('${provider}') AS result`))[0]
    .result;
}

/** Babysitting details only: no bio, zero years, no references. */
async function saveBabysittingDetailsOnly() {
  await asUser("SELECT public.provider_save_onboarding_section('experience',$1::jsonb)", [
    JSON.stringify({
      max_children_per_booking: 2,
      age_group_capabilities: [{ code: "preschool" }],
    }),
  ]);
  await asUser("SELECT public.provider_save_onboarding_section('references',$1::jsonb)", [
    JSON.stringify({ references: [] }),
  ]);
}

async function submitAndApproveDocuments() {
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition','1',true);
    UPDATE public.providers SET onboarding_status='SUBMITTED' WHERE id='${provider}';
    SELECT set_config('app.onboarding_status_transition','',true);
  `);
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM public.provider_documents WHERE provider_id='${provider}'`,
  );
  for (const { id } of rows)
    await asUser(
      "SELECT public.admin_review_provider_document($1, 'approved'::public.verification_status, NULL)",
      [id],
      admin,
    );
}

it("approves a provider with no references and no experience", async () => {
  await saveBabysittingDetailsOnly();
  const { rows: before } = await db.query(
    `SELECT COALESCE(p.bio_en, '') AS bio_en, COALESCE(p.bio_ar, '') AS bio_ar, p.years_experience,
            (SELECT count(*)::int FROM public.provider_references r WHERE r.provider_id = p.id) AS refs
     FROM public.providers p WHERE p.id='${provider}'`,
  );
  expect(before).toEqual([{ bio_en: "", bio_ar: "", years_experience: 0, refs: 0 }]);

  const result = await completion();
  expect(result.errors).toEqual({});
  expect(result.complete).toBe(true);

  await submitAndApproveDocuments();
  await asUser(
    `SELECT public.admin_provider_onboarding_action('${provider}','approve')`,
    [],
    admin,
  );
  const { rows } = await db.query(
    `SELECT onboarding_status FROM public.providers WHERE id='${provider}'`,
  );
  expect(rows).toEqual([{ onboarding_status: "APPROVED" }]);
});

it("still rejects duplicate reference phones when references are given", async () => {
  await saveBabysittingDetailsOnly();
  await expect(
    asUser("SELECT public.provider_save_onboarding_section('references',$1::jsonb)", [
      JSON.stringify({
        references: [
          { full_name: "Synthetic One", relationship: "Work", phone: "01000000146" },
          { full_name: "Synthetic Two", relationship: "Work", phone: "01000000146" },
        ],
      }),
    ]),
  ).rejects.toThrow(/distinct/);
  await expect(
    asUser("SELECT public.provider_save_onboarding_section('references',$1::jsonb)", [
      JSON.stringify({ references: [{ full_name: "No Phone", relationship: "Work", phone: "" }] }),
    ]),
  ).rejects.toThrow(/phone is required/);

  // Rows that bypass the RPC are still caught by completion and block approval.
  await db.exec(`
    INSERT INTO public.provider_references (provider_id, full_name, relationship, phone, sort_order)
    VALUES ('${provider}','Synthetic One','Work','01000000146',1),
           ('${provider}','Synthetic Two','Work','01000000146',2);
  `);
  const result = await completion();
  expect(result.complete).toBe(false);
  expect(result.errors.references).toBe("duplicate_reference_phones");

  await submitAndApproveDocuments();
  await expect(
    asUser(`SELECT public.admin_provider_onboarding_action('${provider}','approve')`, [], admin),
  ).rejects.toThrow(/incomplete/);
});
