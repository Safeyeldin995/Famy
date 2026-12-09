import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = "supabase/migrations/20261210120000_signup_gender_avatar_style.sql";
// Latest full handle_new_user() before this change.
const HANDLE_NEW_USER = "supabase/migrations/20261208210000_phone_signup_profile_verified.sql";

const db = new PGlite();
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TYPE public.app_role AS ENUM ('customer', 'provider', 'admin');
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY, phone text, email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb
    );
    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY, phone text, email text, full_name text, avatar_url text,
      phone_verified boolean NOT NULL DEFAULT false, phone_verified_at timestamptz,
      avatar_style text CONSTRAINT profiles_avatar_style_check
        CHECK (avatar_style IN ('male', 'female', 'initial'))
    );
    CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
    CREATE TABLE public.providers (id uuid PRIMARY KEY, profile_id uuid NOT NULL);
    CREATE TABLE public.provider_onboarding_details (
      provider_id uuid PRIMARY KEY, gender text, area text
    );
  `);
  await db.exec(readFileSync(HANDLE_NEW_USER, "utf8"));
  await db.exec(`
    CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
    REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;
    COMMENT ON FUNCTION public.handle_new_user() IS 'creates the profile';

    -- Providers who finished onboarding before this change.
    INSERT INTO public.profiles (id, full_name) VALUES
      ('${id(1)}', 'Mona'), ('${id(2)}', 'Sara'), ('${id(3)}', 'Omar'), ('${id(4)}', 'Hany');
    UPDATE public.profiles SET avatar_style = 'initial' WHERE id = '${id(3)}';
    INSERT INTO public.providers VALUES
      ('${id(11)}', '${id(1)}'), ('${id(12)}', '${id(2)}'), ('${id(13)}', '${id(3)}'),
      ('${id(14)}', '${id(4)}');
    INSERT INTO public.provider_onboarding_details (provider_id, gender) VALUES
      ('${id(11)}', 'female'), ('${id(13)}', ' Male '), ('${id(14)}', NULL);
  `);
  // id(2) already has a style; onboarding gender never overwrites it.
  await db.query("UPDATE public.profiles SET avatar_style = 'male' WHERE id = $1", [id(2)]);
  await db.query(
    "INSERT INTO public.provider_onboarding_details (provider_id, gender) VALUES ($1, 'female')",
    [id(12)],
  );
  await db.exec(readFileSync(MIGRATION, "utf8"));
});
afterAll(() => db.close());

async function styleOf(uid: string) {
  const { rows } = await db.query<{ avatar_style: string | null }>(
    "SELECT avatar_style FROM public.profiles WHERE id = $1",
    [uid],
  );
  return rows[0]?.avatar_style;
}

async function signUp(uid: string, meta: Record<string, unknown>, phone: string | null = null) {
  await db.query(
    "INSERT INTO auth.users (id, phone, email, raw_user_meta_data) VALUES ($1, $2, $3, $4::jsonb)",
    [uid, phone, phone ? null : `${uid.slice(-4)}@example.test`, JSON.stringify(meta)],
  );
}

describe("sign-up gender", () => {
  it("saves male or female from the sign-up metadata", async () => {
    await signUp(id(21), { full_name: "Ali", signup_role: "customer", avatar_style: "male" });
    await signUp(id(22), { full_name: "Nour", signup_role: "customer", avatar_style: "female" });
    expect(await styleOf(id(21))).toBe("male");
    expect(await styleOf(id(22))).toBe("female");
  });

  it("keeps the rest of the profile insert as before", async () => {
    await signUp(
      id(23),
      { full_name: "Pro", signup_role: "provider", avatar_style: "female" },
      "+201000000023",
    );
    const { rows } = await db.query<{
      full_name: string;
      phone: string;
      phone_verified: boolean;
      role: string;
    }>(
      `SELECT p.full_name, p.phone, p.phone_verified, r.role::text AS role
         FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id WHERE p.id = $1`,
      [id(23)],
    );
    expect(rows[0]).toEqual({
      full_name: "Pro",
      phone: "+201000000023",
      phone_verified: true,
      role: "provider",
    });
    expect(await styleOf(id(23))).toBe("female");
  });

  it("leaves the style empty without a valid choice (no guessing)", async () => {
    await signUp(id(24), { full_name: "Sam" });
    await signUp(id(25), { full_name: "Kim", avatar_style: "initial" });
    await signUp(id(26), { full_name: "Lee", avatar_style: "Male" });
    await signUp(id(27), { full_name: "Ray", avatar_style: 1 });
    for (const uid of [id(24), id(25), id(26), id(27)]) expect(await styleOf(uid)).toBeNull();
  });

  it("keeps handle_new_user's grants and comment", async () => {
    const can = async (role: string) =>
      (
        await db.query<{ ok: boolean }>(
          "SELECT has_function_privilege($1, 'public.handle_new_user()', 'EXECUTE') AS ok",
          [role],
        )
      ).rows[0].ok;
    expect(await can("anon")).toBe(false);
    expect(await can("authenticated")).toBe(false);
    expect(await can("service_role")).toBe(true);
    const { rows } = await db.query<{ c: string }>(
      "SELECT obj_description('public.handle_new_user()'::regprocedure, 'pg_proc') AS c",
    );
    expect(rows[0].c).toBe("creates the profile");
  });
});

describe("provider onboarding gender", () => {
  it("backfills providers who gave their gender and had no style", async () => {
    expect(await styleOf(id(1))).toBe("female");
    // The retired first-letter choice counts as empty.
    expect(await styleOf(id(3))).toBe("male");
    expect(await styleOf(id(4))).toBeNull();
  });

  it("never overwrites a style the provider already has", async () => {
    expect(await styleOf(id(2))).toBe("male");
    await db.query(
      "UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = $1",
      [id(12)],
    );
    expect(await styleOf(id(2))).toBe("male");
  });

  it("fills an empty style when onboarding saves the gender", async () => {
    await db.query(
      "UPDATE public.provider_onboarding_details SET area = 'x' WHERE provider_id = $1",
      [id(14)],
    );
    expect(await styleOf(id(4))).toBeNull();
    await db.query(
      "UPDATE public.provider_onboarding_details SET gender = 'male' WHERE provider_id = $1",
      [id(14)],
    );
    expect(await styleOf(id(4))).toBe("male");

    await db.exec(`
      INSERT INTO public.profiles (id, full_name) VALUES ('${id(5)}', 'New');
      INSERT INTO public.providers VALUES ('${id(15)}', '${id(5)}');
    `);
    await db.query(
      "INSERT INTO public.provider_onboarding_details (provider_id, gender) VALUES ($1, 'other')",
      [id(15)],
    );
    expect(await styleOf(id(5))).toBeNull();
    await db.query(
      "UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = $1",
      [id(15)],
    );
    expect(await styleOf(id(5))).toBe("female");
  });

  it("can run again without changing anything", async () => {
    const before = (await db.query("SELECT id, avatar_style FROM public.profiles ORDER BY id"))
      .rows;
    await db.exec(readFileSync(MIGRATION, "utf8"));
    const after = (await db.query("SELECT id, avatar_style FROM public.profiles ORDER BY id")).rows;
    expect(after).toEqual(before);
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM regexp_matches(
         pg_get_functiondef('public.handle_new_user()'::regprocedure), 'avatar_style', 'g')`,
    );
    expect(rows[0].n).toBe(3);
  });
});
