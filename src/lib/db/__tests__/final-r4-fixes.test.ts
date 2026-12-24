import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  createProviderLifecycleDb,
  IDS,
  queryRows,
  seedDraftProvider,
  tryAsUser,
} from "./provider-lifecycle.harness";

// Final audit round 4: #652 (the single-level teaching RPC follows the group
// rules), #655 (the kids/adults audience holds at booking) and the profiles
// hardening (birth date once, email and deletion mark never from the API).
// #654 lives in student-parent-links.test.ts.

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

async function approvedProviderWith(serviceSlug: string): Promise<string> {
  await seedDraftProvider(db);
  const service = (
    await one<{ id: string }>(`SELECT id FROM public.services WHERE slug = $1`, [serviceSlug])
  ).id;
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition', '1', true);
    UPDATE public.providers
       SET onboarding_status = 'APPROVED', offering_mode = 'both'
     WHERE id = '${IDS.provider}';
    SELECT set_config('app.onboarding_status_transition', '', true);
  `);
  await db.query(`SELECT set_config('app.provider_service_request', '1', true)`);
  await db.query(
    `INSERT INTO public.provider_services (provider_id, service_id, status)
     VALUES ($1, $2, 'pending') ON CONFLICT (provider_id, service_id) DO NOTHING`,
    [IDS.provider, service],
  );
  await db.query(`SELECT set_config('app.provider_service_request', '', true)`);
  return service;
}

type Ids = { service: string; subject: string; curriculum: string; level: string; price: number };

async function skillIds(service: string, subjectCode: string): Promise<Ids> {
  return one<Ids>(
    `SELECT $1::uuid AS service,
            (SELECT id FROM public.teaching_subjects WHERE code = $2) AS subject,
            (SELECT id FROM public.teaching_curricula WHERE code = 'na') AS curriculum,
            (SELECT id FROM public.teaching_levels WHERE code = 'skill_beginner') AS level,
            (SELECT COALESCE(minimum_price, base_price)::int FROM public.services WHERE id = $1) AS price`,
    [service, subjectCode],
  );
}

function upsert(ids: Ids) {
  return tryAsUser(
    db,
    IDS.providerUser,
    `SELECT public.provider_upsert_teaching_capability($1, $2, $3, $4, 60, $5, NULL) AS id`,
    [ids.service, ids.subject, ids.curriculum, ids.level, ids.price],
  );
}

async function capCount(ids: Ids) {
  return Number(
    (
      await one<{ n: string }>(
        `SELECT count(*)::text AS n FROM public.provider_teaching_capabilities
          WHERE provider_id = $1 AND subject_id = $2`,
        [IDS.provider, ids.subject],
      )
    ).n,
  );
}

describe("#652: provider_upsert_teaching_capability follows the group rules", () => {
  it("refuses a language level until «بتدرس لمين؟» is chosen", async () => {
    const service = await approvedProviderWith("language-learning");
    const ids = await skillIds(service, "lang_english");

    const missing = await upsert(ids);
    expect(missing.ok).toBe(false);
    expect(String(missing.error)).toMatch(/TEACHING_AUDIENCE_REQUIRED/);
    expect(await capCount(ids)).toBe(0);

    // Choosing it through the group save, then adding a level through the single RPC, works.
    const group = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_save_teaching_group($1, $2, $3, $4::uuid[], 60, $5, 'kids') AS r`,
      [ids.service, ids.subject, ids.curriculum, [ids.level], ids.price],
    );
    expect(group.error).toBeUndefined();
    const advanced = (
      await one<{ id: string }>(
        `SELECT id FROM public.teaching_levels WHERE code = 'skill_advanced'`,
      )
    ).id;
    const more = await upsert({ ...ids, level: advanced });
    expect(more.error).toBeUndefined();
    const rows = await queryRows<{ learner_audience: string; learner_audience_confirmed: boolean }>(
      db,
      `SELECT learner_audience, learner_audience_confirmed FROM public.provider_teaching_capabilities
        WHERE provider_id = $1 AND subject_id = $2`,
      [IDS.provider, ids.subject],
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.learner_audience === "kids" && r.learner_audience_confirmed)).toBe(
      true,
    );
  });

  it("does not ask a non-language subject for an audience", async () => {
    const service = await approvedProviderWith("quran-lessons");
    await db.exec(`UPDATE public.services SET is_active = true WHERE id = '${service}'`);
    const ids = await skillIds(service, "quran_memorization");
    const res = await upsert(ids);
    expect(res.error).toBeUndefined();
    expect(await capCount(ids)).toBe(1);
  });

  it("refuses a switched-off section or service, in the single RPC and the group save", async () => {
    const service = await approvedProviderWith("quran-lessons");
    await db.exec(`UPDATE public.services SET is_active = true WHERE id = '${service}'`);
    const ids = await skillIds(service, "quran_memorization");
    await db.exec(`UPDATE public.categories SET is_active = false WHERE slug = 'quran'`);

    const single = await upsert(ids);
    expect(single.ok).toBe(false);
    expect(String(single.error)).toMatch(/TEACHING_SERVICE_INACTIVE/);
    const group = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_save_teaching_group($1, $2, $3, $4::uuid[], 60, $5, NULL) AS r`,
      [ids.service, ids.subject, ids.curriculum, [ids.level], ids.price],
    );
    expect(group.ok).toBe(false);
    expect(String(group.error)).toMatch(/TEACHING_SERVICE_INACTIVE/);
    expect(await capCount(ids)).toBe(0);

    // The service switch counts too.
    await db.exec(`UPDATE public.categories SET is_active = true WHERE slug = 'quran'`);
    await db.exec(`UPDATE public.services SET is_active = false WHERE id = '${service}'`);
    const offService = await upsert(ids);
    expect(String(offService.error)).toMatch(/TEACHING_SERVICE_INACTIVE/);
  });

  it("keeps the row function internal", async () => {
    const grants = await one<{ auth: boolean; anon: boolean }>(
      `SELECT has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon
         FROM pg_proc p WHERE p.proname = '_provider_upsert_teaching_capability_row'`,
    );
    expect(grants).toEqual({ auth: false, anon: false });
    const fn = await one<{ secdef: boolean; config: string[] }>(
      `SELECT p.prosecdef AS secdef, p.proconfig AS config
         FROM pg_proc p WHERE p.oid = 'public.provider_upsert_teaching_capability(uuid,uuid,uuid,uuid,integer,integer,uuid)'::regprocedure`,
    );
    expect(fn.secdef).toBe(true);
    expect(fn.config).toEqual(["search_path=public"]);
  });
});

describe("#655: the kids/adults audience holds at booking", () => {
  async function languageCapability(audience: "kids" | "adults" | "all") {
    const service = await approvedProviderWith("language-learning");
    const ids = await skillIds(service, "lang_english");
    const cap = await one<{ id: string }>(
      `INSERT INTO public.provider_teaching_capabilities
         (provider_id, service_id, subject_id, curriculum_id, level_id, session_duration_min,
          session_price, status, learner_audience, learner_audience_confirmed)
       VALUES ($1, $2, $3, $4, $5, 60, $6, 'approved', $7, true)
       RETURNING id`,
      [IDS.provider, ids.service, ids.subject, ids.curriculum, ids.level, ids.price, audience],
    );
    // The adult customer books for themself; the child is their family member.
    await db.query(
      `UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '30 years')::date WHERE id = $1`,
      [IDS.customer],
    );
    return { service, capability: cap.id };
  }

  function book(service: string, capability: string, familyMemberId: string | null) {
    const start = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    start.setUTCMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return tryAsUser(
      db,
      IDS.customer,
      `SELECT public.create_booking(
         p_provider_id => $1, p_service_id => $2, p_address_id => NULL,
         p_start_at => $3::timestamptz, p_end_at => $4::timestamptz, p_idempotency_key => $5::uuid,
         p_family_member_id => $6::uuid, p_teaching_capability_id => $7::uuid,
         p_teaching_subject_code => 'lang_english', p_teaching_curriculum_code => 'na',
         p_teaching_level_code => 'skill_beginner',
         p_supervision_mode => CASE WHEN $6::uuid IS NULL THEN NULL ELSE 'parent_online' END,
         p_service_mode => 'online'
       ) AS r`,
      [
        IDS.provider,
        service,
        start.toISOString(),
        end.toISOString(),
        randomUUID(),
        familyMemberId,
        capability,
      ],
    );
  }

  it("refuses an adult booking a kids-only tutor for themself", async () => {
    const { service, capability } = await languageCapability("kids");
    const res = await book(service, capability, null);
    expect(res.ok).toBe(false);
    expect(String(res.error)).toMatch(/BOOKING_AUDIENCE_KIDS_ONLY/);
    // Booking the same tutor for the child isn't refused for the audience.
    const forChild = await book(service, capability, IDS.childMember);
    expect(String(forChild.error ?? "")).not.toMatch(/BOOKING_AUDIENCE_/);
  });

  it("refuses a child with an adults-only tutor", async () => {
    const { service, capability } = await languageCapability("adults");
    const res = await book(service, capability, IDS.childMember);
    expect(res.ok).toBe(false);
    expect(String(res.error)).toMatch(/BOOKING_AUDIENCE_ADULTS_ONLY/);
    const forSelf = await book(service, capability, null);
    expect(String(forSelf.error ?? "")).not.toMatch(/BOOKING_AUDIENCE_/);
  });

  it("lets «الاتنين» fit both", async () => {
    const { service, capability } = await languageCapability("all");
    expect(String((await book(service, capability, null)).error ?? "")).not.toMatch(
      /BOOKING_AUDIENCE_/,
    );
    expect(String((await book(service, capability, IDS.childMember)).error ?? "")).not.toMatch(
      /BOOKING_AUDIENCE_/,
    );
  });
});

describe("profiles: birth date once, email and deletion mark never from the API", () => {
  async function profile() {
    return one<{
      date_of_birth: string | null;
      email: string | null;
      deleted_at: string | null;
      full_name: string | null;
    }>(
      `SELECT date_of_birth::text, email, deleted_at::text, full_name FROM public.profiles WHERE id = $1`,
      [IDS.customer],
    );
  }

  beforeEach(async () => {
    await seedDraftProvider(db);
    await db.query(`UPDATE public.profiles SET date_of_birth = NULL WHERE id = $1`, [IDS.customer]);
  });

  it("sets the birth date once while it is empty, then refuses a change", async () => {
    const first = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.profiles SET date_of_birth = DATE '2000-01-15' WHERE id = $1`,
      [IDS.customer],
    );
    expect(first.error).toBeUndefined();
    expect((await profile()).date_of_birth).toBe("2000-01-15");

    const again = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.profiles SET date_of_birth = DATE '2012-01-15' WHERE id = $1`,
      [IDS.customer],
    );
    expect(again.ok).toBe(false);
    expect(String(again.error)).toMatch(/PROFILE_BIRTH_DATE_LOCKED/);
    const cleared = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.profiles SET date_of_birth = NULL WHERE id = $1`,
      [IDS.customer],
    );
    expect(String(cleared.error)).toMatch(/PROFILE_BIRTH_DATE_LOCKED/);
    expect((await profile()).date_of_birth).toBe("2000-01-15");

    // Other fields stay editable.
    const name = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.profiles SET full_name = 'Renamed Customer' WHERE id = $1`,
      [IDS.customer],
    );
    expect(name.error).toBeUndefined();
    expect((await profile()).full_name).toBe("Renamed Customer");
  });

  it("refuses a first birth date under 18, and leaves a stored one alone", async () => {
    const save = (date: string) =>
      tryAsUser(
        db,
        IDS.customer,
        `UPDATE public.profiles SET date_of_birth = ${date} WHERE id = $1`,
        [IDS.customer],
      );
    const today = "(now() AT TIME ZONE 'Africa/Cairo')::date";
    for (const young of ["18 years' + interval '1 day", "15 years", "3 years"]) {
      const res = await save(`(${today} - interval '${young}')::date`);
      expect(String(res.error), young).toMatch(/^ACCOUNT_AGE_MINIMUM: /);
    }
    expect((await profile()).date_of_birth).toBeNull();
    // Refusing "3" on the way to "35" leaves the date open, so the right one still saves.
    expect((await save(`(${today} - interval '18 years')::date`)).error).toBeUndefined();

    // An account that already holds a birth date under 18 keeps it, and stays usable.
    await db.query(`UPDATE public.profiles SET date_of_birth = DATE '2012-01-15' WHERE id = $1`, [
      IDS.customer,
    ]);
    const res = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.profiles SET full_name = 'Still Here', date_of_birth = DATE '2012-01-15' WHERE id = $1`,
      [IDS.customer],
    );
    expect(res.error).toBeUndefined();
    expect(await profile()).toMatchObject({ date_of_birth: "2012-01-15", full_name: "Still Here" });
  });

  it("refuses a provider's birth date under 18 on the server too", async () => {
    const save = (date: string) =>
      tryAsUser(
        db,
        IDS.providerUser,
        `INSERT INTO public.provider_onboarding_details (provider_id, date_of_birth)
         SELECT id, ${date} FROM public.providers WHERE profile_id = $1
         RETURNING date_of_birth::text`,
        [IDS.providerUser],
      );
    await db.exec(`DELETE FROM public.provider_onboarding_details`);
    expect(String((await save("CURRENT_DATE - 16 * 365")).error)).toMatch(/^ACCOUNT_AGE_MINIMUM: /);
    expect((await save("DATE '1990-05-01'")).error).toBeUndefined();
    const update = await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.provider_onboarding_details SET date_of_birth = CURRENT_DATE - 16 * 365
        WHERE provider_id IN (SELECT id FROM public.providers WHERE profile_id = $1)`,
      [IDS.providerUser],
    );
    expect(String(update.error)).toMatch(/^ACCOUNT_AGE_MINIMUM: /);
  });

  it("lets an admin correct a birth date", async () => {
    await db.query(`UPDATE public.profiles SET date_of_birth = DATE '2000-01-15' WHERE id = $1`, [
      IDS.customer,
    ]);
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `UPDATE public.profiles SET date_of_birth = DATE '2001-02-20' WHERE id = $1`,
      [IDS.customer],
    );
    expect(res.error).toBeUndefined();
    expect((await profile()).date_of_birth).toBe("2001-02-20");
  });

  it("refuses email and deletion mark changes from the API, even with the birth date empty", async () => {
    const before = await profile();
    const email = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.profiles SET email = 'someone.else@example.com' WHERE id = $1`,
      [IDS.customer],
    );
    expect(email.ok).toBe(false);
    expect(String(email.error)).toMatch(/PROFILE_FIELD_LOCKED/);
    const deleted = await tryAsUser(
      db,
      IDS.customer,
      `UPDATE public.profiles SET deleted_at = now() WHERE id = $1`,
      [IDS.customer],
    );
    expect(deleted.ok).toBe(false);
    expect(String(deleted.error)).toMatch(/PROFILE_FIELD_LOCKED/);
    // An admin can't do it from the API either; those go through their own flows.
    const byAdmin = await tryAsUser(
      db,
      IDS.adminUser,
      `UPDATE public.profiles SET deleted_at = now() WHERE id = $1`,
      [IDS.customer],
    );
    expect(String(byAdmin.error)).toMatch(/PROFILE_FIELD_LOCKED/);
    expect(await profile()).toEqual(before);
  });

  it("leaves SECURITY DEFINER flows and the service role alone", async () => {
    // A checked RPC runs as its owner: the guard lets it through.
    await db.exec(`
      CREATE FUNCTION public.test_r4_definer_write(p_id uuid) RETURNS void
      LANGUAGE sql SECURITY DEFINER SET search_path = public AS $f$
        UPDATE public.profiles
           SET date_of_birth = DATE '1999-09-09', email = 'definer@example.com'
         WHERE id = p_id;
      $f$;
      GRANT EXECUTE ON FUNCTION public.test_r4_definer_write(uuid) TO authenticated;
    `);
    await db.query(`UPDATE public.profiles SET date_of_birth = DATE '2000-01-15' WHERE id = $1`, [
      IDS.customer,
    ]);
    const res = await tryAsUser(db, IDS.customer, `SELECT public.test_r4_definer_write($1)`, [
      IDS.customer,
    ]);
    expect(res.error).toBeUndefined();
    expect(await profile()).toMatchObject({
      date_of_birth: "1999-09-09",
      email: "definer@example.com",
    });

    await db.exec(`SET LOCAL ROLE service_role`);
    await db.query(`UPDATE public.profiles SET deleted_at = now() WHERE id = $1`, [IDS.customer]);
    await db.exec(`RESET ROLE`);
    expect((await profile()).deleted_at).not.toBeNull();
  });
});
