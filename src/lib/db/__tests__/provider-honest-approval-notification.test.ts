import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createMigrationReplayDb, replayAllMigrations } from "./migration-replay.harness";

const user = "00000000-0000-0000-0000-000000010741";
const provider = "00000000-0000-0000-0000-000000010743";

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

async function noticeWithBookable(bookable: boolean) {
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.provider_has_customer_bookable_service(p_provider_id uuid)
    RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT ${bookable ? "true" : "false"} $$;
  `);
  return (
    await db.query<{ n: Record<string, unknown> }>(
      `SELECT public.provider_customer_visibility_notice('${provider}') AS n`,
    )
  ).rows[0].n;
}

it("uses the visible-to-customers title when the provider can be booked", async () => {
  const notice = await noticeWithBookable(true);
  expect(notice.visible === true || notice.visible === "true").toBe(true);
  expect(String(notice.title_ar)).toContain("ظاهرا للعملاء");
});

it("does not claim visibility when the provider still cannot be booked", async () => {
  const notice = await noticeWithBookable(false);
  expect(notice.visible === false || notice.visible === "false" || notice.visible == null).toBe(
    true,
  );
  expect(String(notice.title_ar)).not.toContain("ظاهرا للعملاء");
  expect(String(notice.body_ar).length).toBeGreaterThan(5);
  expect(String(notice.deep_link)).toMatch(/^\/pro/);
});
