import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const ADMIN_USER = "11111111-1111-4111-8111-111111111111";
const OWNER_USER = "22222222-2222-4222-8222-222222222222";
const APPROVED_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PENDING_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EDU_OLD = "c0000000-0000-4000-8000-000000000001";
const EDU_ID = "c0000000-0000-4000-8000-000000000002";
const EDU_PENDING = "c0000000-0000-4000-8000-000000000003";
const EXP_ID = "d0000000-0000-4000-8000-000000000001";
const CERT_ID = "e0000000-0000-4000-8000-000000000001";
const HASH = "a".repeat(64);

function migration(name: string) {
  return readFileSync(
    fileURLToPath(new URL(`../../../../supabase/migrations/${name}`, import.meta.url)),
    "utf8",
  );
}

async function readyDatabase() {
  const db = new PGlite();
  await db.exec(
    [
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;",
      "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;",
      `CREATE FUNCTION public.has_role(p_uid uuid, p_role text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT p_role = 'admin' AND p_uid = '${ADMIN_USER}'::uuid $$;`,
      "CREATE TABLE public.settings (key text PRIMARY KEY, value jsonb NOT NULL);",
      "CREATE TABLE public.providers (id uuid PRIMARY KEY, profile_id uuid NOT NULL, onboarding_status text NOT NULL, deleted_at timestamptz, is_active boolean NOT NULL DEFAULT true, bio_ar text, bio_en text);",
      "CREATE TABLE public.provider_services (id uuid PRIMARY KEY, provider_id uuid NOT NULL, preparation_notes text);",
      "CREATE TABLE public.reviews (id uuid PRIMARY KEY, comment text, provider_reply text, moderation_hidden_at timestamptz, deleted_at timestamptz);",
      "CREATE TABLE public.provider_education (id uuid PRIMARY KEY, provider_id uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE, institution text NOT NULL, degree text NOT NULL, field_of_study text);",
      "CREATE TABLE public.provider_work_experience (id uuid PRIMARY KEY, provider_id uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE, role_title text NOT NULL, place text NOT NULL, description text);",
      "CREATE TABLE public.provider_certificates (id uuid PRIMARY KEY, provider_id uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE, title text NOT NULL, issuer text NOT NULL, status text NOT NULL DEFAULT 'pending');",
      `INSERT INTO public.providers (id, profile_id, onboarding_status) VALUES ('${APPROVED_ID}', '${OWNER_USER}', 'APPROVED'), ('${PENDING_ID}', '${OWNER_USER}', 'SUBMITTED');`,
    ].join("\n"),
  );
  await db.exec(migration("20261128153700_auto_translate_provider_text.sql"));
  // A row saved before this migration must be backfilled.
  await db.exec(
    `INSERT INTO public.provider_education VALUES ('${EDU_OLD}', '${APPROVED_ID}', 'جامعة عين شمس', 'ليسانس آداب', 'لغة إنجليزية');`,
  );
  await db.exec(migration("20261129090000_translate_provider_credentials.sql"));
  return db;
}

async function jobs(db: PGlite) {
  const r = await db.query<{ entity_type: string; entity_id: string; field: string }>(
    "SELECT entity_type, entity_id, field FROM public.text_translation_jobs ORDER BY entity_type, entity_id, field",
  );
  return r.rows.map((j) => `${j.entity_type}:${j.entity_id}:${j.field}`);
}

async function saveTranslation(db: PGlite, entityType: string, id: string, field: string) {
  await db.query(
    "SELECT public.save_text_translation($1, $2, $3, 'en', 'ar', $4, $5, 'test-model')",
    [entityType, id, field, HASH, `en-${field}`],
  );
}

async function read(
  db: PGlite,
  role: "anon" | "authenticated",
  user: string,
  type: string,
  id: string,
) {
  await db.query(`SELECT set_config('request.jwt.claim.sub', '${user}', false);`);
  await db.exec(`SET ROLE ${role}`);
  const r = await db.query<{ field: string; translated_text: string }>(
    "SELECT field, translated_text FROM public.get_text_translations($1, ARRAY[$2]::uuid[], 'en') ORDER BY field",
    [type, id],
  );
  await db.exec("RESET ROLE");
  return r.rows.map((x) => x.field);
}

describe("auto-translation of provider credentials", () => {
  let db: PGlite | undefined;
  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it("backfills existing rows and translates only descriptive fields, never names", async () => {
    db = await readyDatabase();
    expect(await jobs(db)).toEqual([
      `provider_education:${EDU_OLD}:degree`,
      `provider_education:${EDU_OLD}:field_of_study`,
    ]);

    await db.exec(`
      INSERT INTO public.provider_education VALUES ('${EDU_ID}', '${APPROVED_ID}', 'Cairo University', 'بكالوريوس', NULL);
      INSERT INTO public.provider_work_experience VALUES ('${EXP_ID}', '${APPROVED_ID}', 'مدرسة قرآن', 'الأزهر الشريف', 'بحفظ الأطفال جزء عم');
    `);
    const all = await jobs(db);
    expect(all).toContain(`provider_education:${EDU_ID}:degree`);
    expect(all).toContain(`provider_experience:${EXP_ID}:role_title`);
    expect(all).toContain(`provider_experience:${EXP_ID}:description`);
    // Empty field_of_study and proper names (institution, place) are never queued.
    expect(all).not.toContain(`provider_education:${EDU_ID}:field_of_study`);
    expect(all.some((j) => j.endsWith(":institution") || j.endsWith(":place"))).toBe(false);
  });

  it("translates a certificate title only once it is verified, and drops it when it is not", async () => {
    db = await readyDatabase();
    await db.exec(
      `INSERT INTO public.provider_certificates VALUES ('${CERT_ID}', '${APPROVED_ID}', 'إجازة في التجويد', 'معهد القراءات', 'pending');`,
    );
    expect((await jobs(db)).some((j) => j.startsWith("provider_certificate"))).toBe(false);

    await db.exec(
      `UPDATE public.provider_certificates SET status = 'verified' WHERE id = '${CERT_ID}'`,
    );
    expect(await jobs(db)).toContain(`provider_certificate:${CERT_ID}:title`);
    expect((await jobs(db)).some((j) => j.endsWith(":issuer"))).toBe(false);

    await saveTranslation(db, "provider_certificate", CERT_ID, "title");
    expect(await read(db, "anon", "", "provider_certificate", CERT_ID)).toEqual(["title"]);

    await db.exec(
      `UPDATE public.provider_certificates SET status = 'rejected' WHERE id = '${CERT_ID}'`,
    );
    expect(await read(db, "authenticated", ADMIN_USER, "provider_certificate", CERT_ID)).toEqual(
      [],
    );
  });

  it("shows translations with the same visibility as the public credentials", async () => {
    db = await readyDatabase();
    await db.exec(
      `INSERT INTO public.provider_education VALUES ('${EDU_PENDING}', '${PENDING_ID}', 'Alexandria University', 'ماجستير', NULL);`,
    );
    await saveTranslation(db, "provider_education", EDU_OLD, "degree");
    await saveTranslation(db, "provider_education", EDU_PENDING, "degree");

    expect(await read(db, "anon", "", "provider_education", EDU_OLD)).toEqual(["degree"]);
    // A provider still in review: hidden from the public, visible to the owner and admin.
    expect(await read(db, "anon", "", "provider_education", EDU_PENDING)).toEqual([]);
    expect(await read(db, "authenticated", OWNER_USER, "provider_education", EDU_PENDING)).toEqual([
      "degree",
    ]);
    expect(await read(db, "authenticated", ADMIN_USER, "provider_education", EDU_PENDING)).toEqual([
      "degree",
    ]);

    // Suspended (inactive) providers disappear from the public too.
    await db.exec(`UPDATE public.providers SET is_active = false WHERE id = '${APPROVED_ID}'`);
    expect(await read(db, "anon", "", "provider_education", EDU_OLD)).toEqual([]);
  });

  it("forgets translations when the row is deleted and keeps the trigger functions private", async () => {
    db = await readyDatabase();
    await saveTranslation(db, "provider_education", EDU_OLD, "degree");
    await db.exec(`DELETE FROM public.provider_education WHERE id = '${EDU_OLD}'`);
    const left = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.text_translations WHERE entity_id = '${EDU_OLD}'`,
    );
    expect(left.rows[0]!.n).toBe(0);
    expect(await jobs(db)).toEqual([]);

    const grants = await db.query<Record<string, boolean>>(
      `SELECT has_function_privilege('authenticated', 'public.tg_provider_education_text_translation()', 'EXECUTE') AS edu,
              has_function_privilege('anon', 'public.tg_provider_certificate_text_translation()', 'EXECUTE') AS cert,
              has_function_privilege('anon', 'public.get_text_translations(text, uuid[], text)', 'EXECUTE') AS reader`,
    );
    expect(grants.rows[0]).toEqual({ edu: false, cert: false, reader: true });
  });
});
