import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const ADMIN_USER = "11111111-1111-4111-8111-111111111111";
const OWNER_USER = "22222222-2222-4222-8222-222222222222";
const APPROVED_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PENDING_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PS_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const REVIEW_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const HIDDEN_REVIEW_ID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const HASH = "a".repeat(64);

const migrationPath = fileURLToPath(
  new URL(
    "../../../../supabase/migrations/20261128153700_auto_translate_provider_text.sql",
    import.meta.url,
  ),
);

async function readyDatabase() {
  const db = new PGlite();
  await db.exec(
    [
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;",
      "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;",
      `CREATE FUNCTION public.has_role(p_uid uuid, p_role text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT p_role = 'admin' AND p_uid = '${ADMIN_USER}'::uuid $$;`,
      "CREATE TABLE public.settings (key text PRIMARY KEY, value jsonb NOT NULL);",
      "CREATE TABLE public.providers (id uuid PRIMARY KEY, profile_id uuid NOT NULL, onboarding_status text NOT NULL, deleted_at timestamptz, bio_ar text, bio_en text);",
      "CREATE TABLE public.provider_services (id uuid PRIMARY KEY, provider_id uuid NOT NULL, preparation_notes text);",
      "CREATE TABLE public.reviews (id uuid PRIMARY KEY, comment text, provider_reply text, moderation_hidden_at timestamptz, deleted_at timestamptz);",
      `INSERT INTO public.providers VALUES ('${APPROVED_ID}', '${OWNER_USER}', 'APPROVED', NULL, NULL, 'بدرس رياضيات لكل المراحل');`,
      `INSERT INTO public.providers VALUES ('${PENDING_ID}', '${ADMIN_USER}', 'SUBMITTED', NULL, 'I teach French', NULL);`,
      `INSERT INTO public.provider_services VALUES ('${PS_ID}', '${APPROVED_ID}', NULL);`,
      `INSERT INTO public.reviews VALUES ('${REVIEW_ID}', 'Great teacher', NULL, NULL, NULL), ('${HIDDEN_REVIEW_ID}', 'hidden', NULL, now(), NULL);`,
    ].join("\n"),
  );
  await db.exec(readFileSync(migrationPath, "utf8"));
  return db;
}

async function asRole(db: PGlite, role: "anon" | "authenticated" | "service_role", userId = "") {
  await db.query(`SELECT set_config('request.jwt.claim.sub', '${userId}', false);`);
  await db.exec(`SET ROLE ${role}`);
}

async function jobs(db: PGlite) {
  const r = await db.query<{
    entity_type: string;
    entity_id: string;
    field: string;
    source_texts: Record<string, string>;
    version: number;
    attempts: number;
    last_error: string | null;
    next_attempt_at: string;
  }>("SELECT * FROM public.text_translation_jobs ORDER BY entity_type, entity_id");
  return r.rows;
}

async function saveTranslation(
  db: PGlite,
  entityType: string,
  id: string,
  field: string,
  lang: string,
) {
  await db.query("SELECT public.save_text_translation($1, $2, $3, $4, $5, $6, $7, $8)", [
    entityType,
    id,
    field,
    lang,
    lang === "en" ? "ar" : "en",
    HASH,
    `translated-${lang}`,
    "test-model",
  ]);
}

describe("auto-translate migration", () => {
  let db: PGlite | undefined;
  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it("backfills existing bios into the job queue", async () => {
    db = await readyDatabase();
    const rows = await jobs(db);
    expect(rows.map((r) => [r.entity_id, r.field])).toEqual([
      [APPROVED_ID, "bio"],
      [PENDING_ID, "bio"],
    ]);
    expect(rows[0].source_texts).toEqual({ en: "بدرس رياضيات لكل المراحل" });
  });

  it("enqueues on bio change, bumps the version, and ignores no-op updates", async () => {
    db = await readyDatabase();
    await db.exec(`UPDATE public.providers SET bio_ar = 'نبذة جديدة' WHERE id = '${APPROVED_ID}'`);
    let job = (await jobs(db)).find((j) => j.entity_id === APPROVED_ID)!;
    expect(Number(job.version)).toBe(2);
    expect(job.source_texts).toEqual({ ar: "نبذة جديدة", en: "بدرس رياضيات لكل المراحل" });

    await db.exec(`UPDATE public.providers SET bio_ar = 'نبذة جديدة' WHERE id = '${APPROVED_ID}'`);
    job = (await jobs(db)).find((j) => j.entity_id === APPROVED_ID)!;
    expect(Number(job.version)).toBe(2);
  });

  it("clearing all text drops the job and the stored translations", async () => {
    db = await readyDatabase();
    await saveTranslation(db, "provider", APPROVED_ID, "bio", "en");
    await db.exec(
      `UPDATE public.providers SET bio_en = NULL, bio_ar = '  ' WHERE id = '${APPROVED_ID}'`,
    );
    expect((await jobs(db)).some((j) => j.entity_id === APPROVED_ID)).toBe(false);
    const t = await db.query("SELECT 1 FROM public.text_translations WHERE entity_id = $1", [
      APPROVED_ID,
    ]);
    expect(t.rows).toHaveLength(0);
  });

  it("enqueues service preparation notes and forgets them when the service is deleted", async () => {
    db = await readyDatabase();
    await db.exec(
      `UPDATE public.provider_services SET preparation_notes = 'هات كشكول' WHERE id = '${PS_ID}'`,
    );
    expect((await jobs(db)).find((j) => j.entity_id === PS_ID)?.source_texts).toEqual({
      text: "هات كشكول",
    });
    await saveTranslation(db, "provider_service", PS_ID, "preparation_notes", "en");
    await db.exec(`DELETE FROM public.provider_services WHERE id = '${PS_ID}'`);
    expect((await jobs(db)).some((j) => j.entity_id === PS_ID)).toBe(false);
    const t = await db.query("SELECT 1 FROM public.text_translations WHERE entity_id = $1", [
      PS_ID,
    ]);
    expect(t.rows).toHaveLength(0);
  });

  it("claims due jobs once, finishes them, and returns stored hashes", async () => {
    db = await readyDatabase();
    await saveTranslation(db, "provider", APPROVED_ID, "bio", "ar");
    const first = await db.query<{
      entity_id: string;
      attempts: number;
      existing_hashes: Record<string, string>;
    }>("SELECT * FROM public.claim_text_translation_jobs(10)");
    expect(first.rows).toHaveLength(2);
    expect(first.rows.find((r) => r.entity_id === APPROVED_ID)?.existing_hashes).toEqual({
      ar: HASH,
    });
    expect(first.rows.every((r) => r.attempts === 1)).toBe(true);

    const second = await db.query("SELECT * FROM public.claim_text_translation_jobs(10)");
    expect(second.rows).toHaveLength(0);

    await db.query(
      "SELECT public.finish_text_translation_job($1, $2, 'bio', 1, true, NULL, ARRAY['en'])",
      ["provider", APPROVED_ID],
    );
    expect((await jobs(db)).some((j) => j.entity_id === APPROVED_ID)).toBe(false);
    // 'ar' was not kept, so its stale translation is removed.
    const t = await db.query(
      "SELECT target_lang FROM public.text_translations WHERE entity_id = $1",
      [APPROVED_ID],
    );
    expect(t.rows).toHaveLength(0);
  });

  it("keeps the job when the text changed during translation", async () => {
    db = await readyDatabase();
    await db.query("SELECT * FROM public.claim_text_translation_jobs(10)");
    await db.exec(`UPDATE public.providers SET bio_en = 'Updated bio' WHERE id = '${APPROVED_ID}'`);
    await db.query(
      "SELECT public.finish_text_translation_job('provider', $1, 'bio', 1, true, NULL, ARRAY['ar'])",
      [APPROVED_ID],
    );
    const job = (await jobs(db)).find((j) => j.entity_id === APPROVED_ID)!;
    expect(Number(job.version)).toBe(2);
    const due = await db.query("SELECT * FROM public.claim_text_translation_jobs(10)");
    expect(due.rows.map((r) => (r as { entity_id: string }).entity_id)).toContain(APPROVED_ID);
  });

  it("backs off a failed job and records a short error", async () => {
    db = await readyDatabase();
    await db.query("SELECT * FROM public.claim_text_translation_jobs(10)");
    await db.query(
      "SELECT public.finish_text_translation_job('provider', $1, 'bio', 1, false, $2, ARRAY[]::text[])",
      [APPROVED_ID, "x".repeat(900)],
    );
    const job = (await jobs(db)).find((j) => j.entity_id === APPROVED_ID)!;
    expect(job.last_error).toHaveLength(500);
    expect(new Date(job.next_attempt_at).getTime()).toBeGreaterThan(Date.now());
  });

  it("enforces the daily character cap and the on/off switch", async () => {
    db = await readyDatabase();
    await db.exec(
      `UPDATE public.settings SET value = value || '{"daily_char_cap": 100}'::jsonb WHERE key = 'text_translation'`,
    );
    const ok = async (n: number) =>
      (
        await db!.query<{ r: boolean }>("SELECT public.reserve_text_translation_budget($1) AS r", [
          n,
        ])
      ).rows[0].r;
    expect(await ok(60)).toBe(true);
    expect(await ok(60)).toBe(false);
    expect(await ok(40)).toBe(true);
    expect(await ok(1)).toBe(false);
    expect(await ok(0)).toBe(false);

    await db.exec(
      `UPDATE public.settings SET value = value || '{"enabled": false, "daily_char_cap": 100000}'::jsonb WHERE key = 'text_translation'`,
    );
    expect(await ok(1)).toBe(false);
  });

  it("serves translations only for text the viewer may read", async () => {
    db = await readyDatabase();
    await saveTranslation(db, "provider", APPROVED_ID, "bio", "en");
    await saveTranslation(db, "provider", PENDING_ID, "bio", "ar");
    await saveTranslation(db, "review", REVIEW_ID, "comment", "ar");
    await saveTranslation(db, "review", HIDDEN_REVIEW_ID, "comment", "ar");

    await asRole(db, "anon");
    const read = async (type: string, ids: string[], lang: string) =>
      (
        await db!.query<{ entity_id: string }>(
          "SELECT * FROM public.get_text_translations($1, $2::uuid[], $3)",
          [type, `{${ids.join(",")}}`, lang],
        )
      ).rows.map((r) => r.entity_id);

    expect(await read("provider", [APPROVED_ID], "en")).toEqual([APPROVED_ID]);
    expect(await read("provider", [PENDING_ID], "ar")).toEqual([]);
    expect(await read("review", [REVIEW_ID, HIDDEN_REVIEW_ID], "ar")).toEqual([REVIEW_ID]);
    expect(await read("provider", [APPROVED_ID], "fr")).toEqual([]);
    expect(await read("unknown", [APPROVED_ID], "en")).toEqual([]);

    await db.exec("RESET ROLE");
    await asRole(db, "authenticated", ADMIN_USER);
    // The pending provider's owner (here the admin user) and admins can read it.
    expect(await read("provider", [PENDING_ID], "ar")).toEqual([PENDING_ID]);
    await db.exec("RESET ROLE");

    await db.exec(`UPDATE public.providers SET deleted_at = now() WHERE id = '${APPROVED_ID}'`);
    await asRole(db, "anon");
    expect(await read("provider", [APPROVED_ID], "en")).toEqual([]);
    await db.exec("RESET ROLE");

    await db.exec(`UPDATE public.reviews SET deleted_at = now() WHERE id = '${REVIEW_ID}'`);
    await asRole(db, "anon");
    expect(await read("review", [REVIEW_ID], "ar")).toEqual([]);
  });

  it("clears a cached review translation when the review text changes", async () => {
    db = await readyDatabase();
    await saveTranslation(db, "review", REVIEW_ID, "comment", "ar");
    await saveTranslation(db, "review", REVIEW_ID, "provider_reply", "ar");
    await db.exec(`UPDATE public.reviews SET comment = 'Changed' WHERE id = '${REVIEW_ID}'`);
    const t = await db.query<{ field: string }>(
      "SELECT field FROM public.text_translations WHERE entity_id = $1",
      [REVIEW_ID],
    );
    expect(t.rows.map((r) => r.field)).toEqual(["provider_reply"]);

    const src = await db.query<{ source_text: string }>(
      "SELECT * FROM public.review_text_for_translation($1, 'comment')",
      [REVIEW_ID],
    );
    expect(src.rows[0].source_text).toBe("Changed");
    const hidden = await db.query(
      "SELECT * FROM public.review_text_for_translation($1, 'comment')",
      [HIDDEN_REVIEW_ID],
    );
    expect(hidden.rows).toHaveLength(0);
  });

  it("keeps internals away from anon and signed-in users", async () => {
    db = await readyDatabase();
    for (const role of ["anon", "authenticated"] as const) {
      await asRole(db, role, role === "authenticated" ? OWNER_USER : "");
      for (const sql of [
        "SELECT * FROM public.text_translations",
        "SELECT * FROM public.text_translation_jobs",
        "SELECT * FROM public.text_translation_usage",
        "SELECT * FROM public.claim_text_translation_jobs(1)",
        "SELECT public.reserve_text_translation_budget(1)",
        `SELECT public.enqueue_text_translation('provider', '${APPROVED_ID}', 'bio', '{"en":"x"}')`,
        `SELECT public.save_text_translation('provider', '${APPROVED_ID}', 'bio', 'ar', 'en', '${HASH}', 'x', 'm')`,
        "SELECT public.claim_text_translation_ticket(gen_random_uuid())",
        "SELECT public.famy_invoke_text_translation_worker()",
        `SELECT * FROM public.review_text_for_translation('${REVIEW_ID}', 'comment')`,
      ]) {
        await expect(db.query(sql)).rejects.toThrow(/permission denied/);
      }
      await db.exec("RESET ROLE");
    }
  });

  it("single-use tickets expire after one claim", async () => {
    db = await readyDatabase();
    const id = (
      await db.query<{ id: string }>(
        "INSERT INTO public.text_translation_worker_tickets DEFAULT VALUES RETURNING id",
      )
    ).rows[0].id;
    const claim = async () =>
      (
        await db!.query<{ r: boolean }>("SELECT public.claim_text_translation_ticket($1) AS r", [
          id,
        ])
      ).rows[0].r;
    expect(await claim()).toBe(true);
    expect(await claim()).toBe(false);
  });
});
