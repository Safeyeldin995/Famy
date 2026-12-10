import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = "supabase/migrations/20261210140000_profiles_locale_default_ar.sql";

const db = new PGlite();
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  await db.exec(`
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, locale text NOT NULL DEFAULT 'en');
    CREATE TABLE public.zones (
      id uuid PRIMARY KEY, name_ar text NOT NULL, name_en text NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO public.profiles (id, locale) VALUES ('${id(1)}', 'en'), ('${id(2)}', 'ar');
    INSERT INTO public.zones (id, name_ar, name_en) VALUES
      ('${id(10)}', 'السادس من اكتوبر', '6th of october'),
      ('${id(11)}', 'المعادي', 'Maadi');
  `);
  const sql = readFileSync(MIGRATION, "utf8");
  await db.exec(sql);
  // Idempotent: running it again changes nothing.
  await db.exec(sql);
});

afterAll(async () => {
  await db.close();
});

describe("profiles locale default and zone spelling", () => {
  it("starts new profiles in Arabic", async () => {
    await db.exec(`INSERT INTO public.profiles (id) VALUES ('${id(3)}')`);
    const { rows } = await db.query<{ locale: string }>(
      `SELECT locale FROM public.profiles WHERE id = $1`,
      [id(3)],
    );
    expect(rows[0].locale).toBe("ar");
  });

  it("keeps the language of existing profiles", async () => {
    const { rows } = await db.query<{ locale: string }>(
      `SELECT locale FROM public.profiles WHERE id IN ($1, $2) ORDER BY id`,
      [id(1), id(2)],
    );
    expect(rows.map((r) => r.locale)).toEqual(["en", "ar"]);
  });

  it("fixes only the exact misspelled zone name", async () => {
    const { rows } = await db.query<{ name_ar: string }>(
      `SELECT name_ar FROM public.zones ORDER BY id`,
    );
    expect(rows.map((r) => r.name_ar)).toEqual(["السادس من أكتوبر", "المعادي"]);
  });
});
