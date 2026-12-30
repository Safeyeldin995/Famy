import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createMigrationReplayDb, replayAllMigrations } from "./migration-replay.harness";

const user = "00000000-0000-0000-0000-000000010741";
const provider = "00000000-0000-0000-0000-000000010743";
/** Arabic shadda (tashkeel) — must not appear in UI strings or this file's literals. */
const SHADDA = "\u0651";

let db: PGlite;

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
    INSERT INTO auth.users(id) VALUES ('${user}');
    INSERT INTO public.providers(id,profile_id,hourly_rate,onboarding_status,offering_mode,is_active)
      VALUES ('${provider}','${user}',1,'APPROVED','online',true);
  `);
});

afterEach(async () => {
  await db.exec("ROLLBACK");
});

it("uses the real bookable rule for the visibility notice", async () => {
  const [{ bookable }] = (
    await db.query<{ bookable: boolean }>(
      `SELECT public.provider_has_customer_bookable_service('${provider}') AS bookable`,
    )
  ).rows;
  const notice = (
    await db.query<{ n: Record<string, unknown> }>(
      `SELECT public.provider_customer_visibility_notice('${provider}') AS n`,
    )
  ).rows[0].n;
  const visible = notice.visible === true || notice.visible === "true";
  expect(visible).toBe(bookable);
  if (!bookable) {
    expect(String(notice.title_ar)).not.toContain("ظاهرا للعملاء");
    expect(String(notice.body_ar)).not.toMatch(/^تمت الموافقة على طلبك، وأصبحت ظاهرا/);
    expect(String(notice.body_ar)).not.toContain(SHADDA);
  }
});

it("maps blocker codes through one shared copy table", async () => {
  const [{ ar_line, en_line }] = (
    await db.query<{ ar_line: string; en_line: string }>(
      `SELECT
        public.provider_customer_visibility_blocker_copy('teaching_price_out_of_bounds', 'ar') AS ar_line,
        public.provider_customer_visibility_blocker_copy('teaching_price_out_of_bounds', 'en') AS en_line`,
    )
  ).rows;
  expect(ar_line).toContain("عدله من المواد");
  expect(ar_line).not.toContain(SHADDA);
  expect(en_line).toContain("Subjects");
});

it("after unsuspend context does not open with application-approved wording", async () => {
  const notice = (
    await db.query<{ n: Record<string, unknown> }>(
      `SELECT public.provider_customer_visibility_notice('${provider}', true) AS n`,
    )
  ).rows[0].n;
  expect(String(notice.body_ar)).not.toMatch(/^تمت الموافقة على طلبك/);
  expect(String(notice.body_ar)).toContain("أعدنا تفعيل حسابك");
});