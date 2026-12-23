import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createMigrationReplayDb,
  grantAdminOnlyRole,
  replayAllMigrations,
} from "./migration-replay.harness";

/**
 * Admin pre-launch fixes (PO decisions, December 2026), on every migration
 * replayed (20261223100000 included):
 *
 * 1. Partial approval: approve-all approves only pending rows, so a service
 *    (and its teaching groups) the admin rejected stays rejected and is never
 *    bookable; the approval notification names only what was approved.
 *    Since 20261224100000 the server enforces the rule itself: approve-all
 *    refuses while any item is pending or when no service is accepted, and a
 *    teaching group of a rejected, paused or removed service is never accepted.
 * 2. A rejected item does not strand the provider: while the application is in
 *    review, rejecting a document, a service or a teaching group sends no
 *    notification (the provider cannot act yet). «اطلب تعديل» sends one
 *    notification with every rejected item and moves the application to
 *    NEEDS_CHANGES, where the provider can edit. Approved providers are still
 *    notified at once.
 */
const user = "00000000-0000-0000-0000-00000000a101";
const provider = "00000000-0000-0000-0000-00000000a102";
const care = "00000000-0000-0000-0000-00000000a103";
const tutoring = "00000000-0000-0000-0000-00000000a104";
const zone = "00000000-0000-0000-0000-00000000a105";
const admin = "00000000-0000-0000-0000-00000000a106";
const customer = "00000000-0000-0000-0000-00000000a107";
let db: PGlite;

beforeAll(async () => {
  db = await createMigrationReplayDb();
  await replayAllMigrations(db);
  await db.exec(
    "ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb",
  );
}, 60_000);
afterAll(async () => {
  await db?.close();
});

/**
 * A complete in-person application with two services: elder care companion
 * (priced in range) and tutoring with one teaching group, both pending, and
 * both identity documents.
 */
beforeEach(async () => {
  await db.exec(`BEGIN;
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${user}', '{"signup_role":"provider","full_name":"Partial Applicant"}'),
      ('${admin}', '{"full_name":"Partial Admin"}');
    UPDATE public.profiles SET phone = 'synthetic-phone', avatar_url = 'synthetic/avatar.jpg' WHERE id = '${user}';
    INSERT INTO public.providers(id,profile_id,hourly_rate,onboarding_status,offering_mode,care_type)
      VALUES ('${provider}','${user}',1,'DRAFT','in_person','companion');
    INSERT INTO public.provider_onboarding_details(provider_id,date_of_birth,accuracy_confirmed_at,gender)
      VALUES ('${provider}','1990-01-01',now(),'female');
    INSERT INTO public.settings (key, value) VALUES ('elder_care_allow_companions', 'true'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    INSERT INTO public.services(id,category_id,slug,name_en,name_ar,provider_pricing_allowed,minimum_price,maximum_price)
      SELECT '${care}',id,'synthetic-partial-care','Partial care','رعاية تجريبية',true,100,500
      FROM public.categories WHERE slug='elderly-care';
    INSERT INTO public.services(id,category_id,slug,name_en,name_ar)
      SELECT '${tutoring}',id,'synthetic-partial-tutoring','Partial tutoring','دروس تجريبية'
      FROM public.categories WHERE slug='tutoring';
    INSERT INTO public.provider_services(provider_id,service_id,status,price_override) VALUES
      ('${provider}','${care}','pending',150),
      ('${provider}','${tutoring}','pending',NULL);
    INSERT INTO public.provider_teaching_capabilities(provider_id,service_id,subject_id,curriculum_id,level_id,session_duration_min,session_price,status)
      SELECT '${provider}','${tutoring}',(SELECT id FROM public.teaching_subjects ORDER BY code LIMIT 1),
        (SELECT id FROM public.teaching_curricula ORDER BY code LIMIT 1),
        (SELECT id FROM public.teaching_levels ORDER BY code LIMIT 1),60,400,'pending';
    INSERT INTO public.zones(id,name_en,name_ar,center_lat,center_lng,radius_km)
      VALUES ('${zone}','Partial zone','منطقة تجريبية',30,31,5);
    INSERT INTO public.zone_providers(provider_id,zone_id) VALUES ('${provider}','${zone}');
    INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES
      ('${provider}','id_card_front','synthetic/front.jpg'),
      ('${provider}','id_card_back','synthetic/back.jpg');
  `);
  await grantAdminOnlyRole(db, admin);
  await setStatus("UNDER_REVIEW");
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});

async function setStatus(status: string) {
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition','1',true);
    UPDATE public.providers SET onboarding_status='${status}' WHERE id='${provider}';
    SELECT set_config('app.onboarding_status_transition','',true);
  `);
}

/** Runs one statement as the signed-in admin (aal2), like the admin page does. */
async function asAdmin<T>(sql: string): Promise<T[]> {
  await db.exec("SAVEPOINT admin_call");
  try {
    await db.query(
      "SELECT set_config('request.jwt.claims', json_build_object('sub',$1::text,'role','authenticated','aal','aal2')::text, true), set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.aal','aal2',true)",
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

const rejectService = (id: string, reason: string) =>
  asAdmin(
    `SELECT public.admin_set_provider_service_status(
       (SELECT ps.id FROM public.provider_services ps WHERE ps.provider_id='${provider}' AND ps.service_id='${id}'),
       'rejected', '${reason}')`,
  );
const approveService = (id: string) =>
  asAdmin(
    `SELECT public.admin_set_provider_service_status(
       (SELECT ps.id FROM public.provider_services ps WHERE ps.provider_id='${provider}' AND ps.service_id='${id}'),
       'approved', NULL)`,
  );
const reviewDocument = (type: string, status: string, reason: string | null) =>
  asAdmin(
    `SELECT public.admin_review_provider_document(
       (SELECT d.id FROM public.provider_documents d WHERE d.provider_id='${provider}' AND d.type='${type}'),
       '${status}', ${reason ? `'${reason}'` : "NULL"}, NULL)`,
  );

/** The rest of the admin's decisions: both identity documents and the care service accepted. */
async function acceptDocumentsAndCare() {
  await reviewDocument("id_card_front", "approved", null);
  await reviewDocument("id_card_back", "approved", null);
  await approveService(care);
}

const approveAll = () =>
  asAdmin<{ r: Record<string, number> }>(
    `SELECT public.admin_approve_provider_application_all('${provider}') AS r`,
  );

const groupIds = `ARRAY(SELECT c.id FROM public.provider_teaching_capabilities c WHERE c.provider_id='${provider}')`;

/** A provider-side lifecycle state set directly (pause/remove happen after an approval). */
async function setServiceStatusDirectly(service: string, status: string) {
  await db.exec(`
    SELECT set_config('request.jwt.claim.sub','${admin}',true);
    UPDATE public.provider_services SET status='${status}' WHERE provider_id='${provider}' AND service_id='${service}';
    SELECT set_config('request.jwt.claim.sub','',true);
  `);
}

async function providerStatus() {
  const { rows } = await db.query<{ s: string }>(
    `SELECT onboarding_status::text AS s FROM public.providers WHERE id='${provider}'`,
  );
  return rows[0].s;
}

async function notifications() {
  const { rows } = await db.query<{ type: string; body_ar: string; body_en: string }>(
    `SELECT n.type, n.body_ar, n.body_en FROM public.notifications n
     WHERE n.user_id='${user}' ORDER BY n.created_at, n.type`,
  );
  return rows;
}

async function statusOf(table: "provider_services" | "provider_teaching_capabilities", service: string) {
  const { rows } = await db.query<{ status: string }>(
    `SELECT status::text AS status FROM public.${table} WHERE provider_id='${provider}' AND service_id='${service}'`,
  );
  return rows.map((row) => row.status);
}

describe("partial approval (approve-all only approves pending rows)", () => {
  it("keeps the rejected service and its teaching group rejected and approves the rest", async () => {
    // The admin decides every item first, as the page requires.
    await reviewDocument("id_card_front", "approved", null);
    await reviewDocument("id_card_back", "approved", null);
    await rejectService(tutoring, "Subjects need a clear price");
    await approveService(care);

    const [{ r }] = await asAdmin<{ r: Record<string, number> }>(
      `SELECT public.admin_approve_provider_application_all('${provider}') AS r`,
    );
    expect(r).toEqual({ approved_documents: 0, approved_services: 0, approved_teaching_groups: 0 });

    const { rows } = await db.query<{ s: string }>(
      `SELECT onboarding_status::text AS s FROM public.providers WHERE id='${provider}'`,
    );
    expect(rows[0].s).toBe("APPROVED");
    expect(await statusOf("provider_services", care)).toEqual(["approved"]);
    expect(await statusOf("provider_services", tutoring)).toEqual(["rejected"]);
    expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["rejected"]);
  });

  it("never makes the rejected service bookable", async () => {
    await rejectService(tutoring, "Subjects need a clear price");
    await acceptDocumentsAndCare();
    await approveAll();

    // The marketplace eligibility every customer list and booking check reads
    // (search_marketplace_providers, marketplace_provider_bookable_services).
    const eligibility = async (service: string) =>
      (
        await db.query<{ service_approved: boolean; is_eligible: boolean; failure_reasons: string[] }>(
          `SELECT x.service_approved, x.is_eligible, x.failure_reasons
           FROM public.marketplace_eligibility_internal('${provider}', '${service}', NULL, 'in_person') x`,
        )
      ).rows;
    const [rejected] = await eligibility(tutoring);
    expect(rejected.service_approved).toBe(false);
    expect(rejected.is_eligible).toBe(false);
    expect(rejected.failure_reasons).toContain("Provider-service relationship was rejected by admin");
    const [approved] = await eligibility(care);
    expect(approved.service_approved).toBe(true);
    expect(approved.failure_reasons).not.toContain(
      "Provider-service relationship was rejected by admin",
    );

    // The booking guards refuse a booking for the rejected service (the
    // marketplace eligibility check first, then tg_validate_booking_service).
    await db.exec(`
      INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${customer}', '{"signup_role":"customer","full_name":"Partial Customer"}');
      UPDATE public.profiles SET phone = '01000000107' WHERE id = '${customer}';
      INSERT INTO public.user_roles (user_id, role) VALUES ('${customer}', 'customer') ON CONFLICT DO NOTHING;
    `);
    await db.exec("SAVEPOINT booking_try");
    // As the customer (the booking triggers read auth.uid()); RLS is not what is tested here.
    await db.query(
      "SELECT set_config('request.jwt.claims', json_build_object('sub',$1::text,'role','authenticated')::text, true), set_config('request.jwt.claim.sub',$1,true)",
      [customer],
    );
    const error = await db
      .query(
        `INSERT INTO public.bookings (customer_id, provider_id, service_id, start_at, end_at, service_mode)
         VALUES ('${customer}', '${provider}', '${tutoring}', now() + interval '2 days',
                 now() + interval '2 days 1 hour', 'in_person')`,
      )
      .then(
        () => null,
        (e: { message: string }) => e,
      );
    await db.exec("ROLLBACK TO SAVEPOINT booking_try; RELEASE SAVEPOINT booking_try");
    await db.query("SELECT set_config('request.jwt.claim.sub','',true)");
    expect(error?.message).toMatch(
      /Provider is not marketplace eligible|BOOKING_PROVIDER_INELIGIBLE/,
    );
  });

  it("names only the approved service in the approval notification", async () => {
    await rejectService(tutoring, "Subjects need a clear price");
    await acceptDocumentsAndCare();
    await approveAll();
    const approval = (await notifications()).filter((n) => n.type === "provider_onboarding_approved");
    expect(approval).toHaveLength(1);
    expect(approval[0].body_ar).toContain("رعاية تجريبية");
    expect(approval[0].body_ar).not.toContain("دروس تجريبية");
    expect(approval[0].body_en).toContain("Partial care");
    expect(approval[0].body_en).not.toContain("Partial tutoring");
  });
});

describe("the approval rule on the server (20261224100000)", () => {
  const refusal = (hint: string) =>
    expect.objectContaining({ code: "23514", hint });

  it("refuses while a service is still pending (a stale tab or a direct call) and changes nothing", async () => {
    await rejectService(tutoring, "Subjects need a clear price");
    await reviewDocument("id_card_front", "approved", null);
    await reviewDocument("id_card_back", "approved", null);
    await expect(approveAll()).rejects.toEqual(refusal("items_pending"));
    expect(await providerStatus()).toBe("UNDER_REVIEW");
    expect(await statusOf("provider_services", care)).toEqual(["pending"]);
  });

  it("refuses while a document is still pending", async () => {
    await rejectService(tutoring, "Subjects need a clear price");
    await acceptDocumentsAndCare();
    // A new upload the admin has not opened yet.
    await db.exec(
      `INSERT INTO public.provider_documents(provider_id,type,storage_path) VALUES ('${provider}','id_card_back','synthetic/back-2.jpg')`,
    );
    await expect(approveAll()).rejects.toEqual(refusal("items_pending"));
    expect(await providerStatus()).toBe("UNDER_REVIEW");
  });

  it("refuses while a teaching group of an accepted service is still pending", async () => {
    await acceptDocumentsAndCare();
    await approveService(tutoring);
    expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["pending"]);
    await expect(approveAll()).rejects.toEqual(refusal("items_pending"));
    expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["pending"]);
  });

  it("refuses when every service is rejected", async () => {
    await reviewDocument("id_card_front", "approved", null);
    await reviewDocument("id_card_back", "approved", null);
    await rejectService(care, "Price outside the range");
    await rejectService(tutoring, "Subjects need a clear price");
    await expect(approveAll()).rejects.toEqual(refusal("no_approved_service"));
    expect(await providerStatus()).toBe("UNDER_REVIEW");
  });

  it("leaves a pending group of a paused or removed service out of the decision", async () => {
    for (const status of ["paused", "removed"]) {
      await db.exec("SAVEPOINT lifecycle");
      await acceptDocumentsAndCare();
      await setServiceStatusDirectly(tutoring, status);
      const [{ r }] = await approveAll();
      expect(r).toEqual({ approved_documents: 0, approved_services: 0, approved_teaching_groups: 0 });
      expect(await providerStatus()).toBe("APPROVED");
      expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["pending"]);
      await db.exec("ROLLBACK TO SAVEPOINT lifecycle; RELEASE SAVEPOINT lifecycle");
    }
  });

  it("never accepts a teaching group whose service is rejected, paused or removed", async () => {
    const acceptGroup = () =>
      asAdmin(`SELECT public.admin_review_teaching_group(${groupIds}, 'approved', NULL)`);
    await rejectService(tutoring, "Subjects need a clear price");
    await expect(acceptGroup()).rejects.toThrow(/TEACHING_SERVICE_NOT_REVIEWABLE/);
    expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["rejected"]);

    for (const status of ["paused", "removed"]) {
      await db.exec("SAVEPOINT lifecycle");
      await setServiceStatusDirectly(tutoring, status);
      await db.exec(
        `UPDATE public.provider_teaching_capabilities SET status='pending' WHERE provider_id='${provider}'`,
      );
      await expect(acceptGroup()).rejects.toThrow(/TEACHING_SERVICE_NOT_REVIEWABLE/);
      // Rejecting such a group still works.
      await asAdmin(`SELECT public.admin_review_teaching_group(${groupIds}, 'rejected', 'Service is off')`);
      expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["rejected"]);
      await db.exec("ROLLBACK TO SAVEPOINT lifecycle; RELEASE SAVEPOINT lifecycle");
    }
  });

  it("still accepts a teaching group of a pending or accepted service", async () => {
    await asAdmin(`SELECT public.admin_review_teaching_group(${groupIds}, 'approved', NULL)`);
    expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["approved"]);
  });

  it("stamps provider_services.reviewed_at on each decision, and clients cannot write it", async () => {
    const reviewedAt = async () =>
      (
        await db.query<{ t: string | null }>(
          `SELECT reviewed_at::text AS t FROM public.provider_services WHERE provider_id='${provider}' AND service_id='${care}'`,
        )
      ).rows[0].t;
    expect(await reviewedAt()).toBeNull();
    await rejectService(care, "Price outside the range");
    expect(await reviewedAt()).not.toBeNull();
    await db.exec(
      `UPDATE public.provider_services SET reviewed_at = NULL, preparation_notes = 'x' WHERE provider_id='${provider}' AND service_id='${care}'`,
    );
    expect(await reviewedAt()).not.toBeNull();
  });

  it("re-running the migration changes nothing", async () => {
    const definitions = async () =>
      (
        await db.query<{ d: string }>(
          `SELECT pg_get_functiondef('public.admin_approve_provider_application_all(uuid)'::regprocedure)
                  || pg_get_functiondef('public.admin_review_teaching_group(uuid[],text,text)'::regprocedure) AS d`,
        )
      ).rows[0].d;
    const before = await definitions();
    await db.exec(
      readFileSync(
        resolve(__dirname, "../../../../supabase/migrations/20261224100000_approval_rule_server_guard.sql"),
        "utf8",
      ),
    );
    expect(await definitions()).toBe(before);
    expect(before.match(/TEACHING_SERVICE_NOT_REVIEWABLE/g)).toHaveLength(1);
    expect(before.match(/items_pending/g)).toHaveLength(1);
  });
});

describe("rejected items reach the provider with «اطلب تعديل»", () => {
  it("sends nothing while the application is in review", async () => {
    await rejectService(tutoring, "Subjects need a clear price");
    await reviewDocument("id_card_back", "rejected", "The photo is blurry");
    expect(await notifications()).toEqual([]);
  });

  it("sends nothing for a teaching group rejected in review", async () => {
    await asAdmin(
      `SELECT public.admin_review_teaching_group(
         ARRAY(SELECT c.id FROM public.provider_teaching_capabilities c WHERE c.provider_id='${provider}'),
         'rejected', 'Not this curriculum')`,
    );
    expect(await statusOf("provider_teaching_capabilities", tutoring)).toEqual(["rejected"]);
    expect(await notifications()).toEqual([]);
  });

  it("moves the application to NEEDS_CHANGES with one notification that lists every item", async () => {
    await rejectService(tutoring, "Subjects need a clear price");
    await reviewDocument("id_card_back", "rejected", "The photo is blurry");
    // What the admin page sends: the first section and every rejected item in the reason.
    await asAdmin(
      `SELECT public.admin_review_provider_section('${provider}', 'identity_documents', 'request_changes',
         'Back of ID: The photo is blurry; Partial tutoring: Subjects need a clear price')`,
    );
    const { rows } = await db.query<{ s: string; editable: boolean; code: string }>(
      `SELECT onboarding_status::text AS s, public.provider_onboarding_editable(onboarding_status) AS editable,
              review_reason_code AS code
       FROM public.providers WHERE id='${provider}'`,
    );
    expect(rows[0]).toEqual({ s: "NEEDS_CHANGES", editable: true, code: "identity_documents" });
    const sent = await notifications();
    expect(sent.map((n) => n.type)).toEqual(["provider_onboarding_needs_changes"]);
    expect(sent[0].body_en).toContain("Back of ID: The photo is blurry");
    expect(sent[0].body_en).toContain("Partial tutoring: Subjects need a clear price");
  });

  it("still notifies at once when the provider can act (needs changes, approved)", async () => {
    await setStatus("NEEDS_CHANGES");
    await reviewDocument("id_card_back", "rejected", "The photo is blurry");
    expect((await notifications()).map((n) => n.type)).toEqual(["provider_document_rejected"]);

    await setStatus("APPROVED");
    await rejectService(tutoring, "Subjects need a clear price");
    expect((await notifications()).map((n) => n.type)).toEqual([
      "provider_document_rejected",
      "provider_service_rejected",
    ]);
  });
});
