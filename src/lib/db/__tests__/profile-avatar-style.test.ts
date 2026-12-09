import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = "supabase/migrations/20261209180000_profile_avatar_style.sql";

const db = new PGlite();
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const CUSTOMER = id(1);
const PROVIDER_USER = id(2);
const PROVIDER = id(10);
const BOOKING = id(20);

// Small stand-ins for the marketplace functions with the same signatures, grants
// and avatar lines as the real ones, so the in-place patch is exercised.
const MARKETPLACE_STUBS = `
  CREATE FUNCTION public.search_marketplace_providers(
    p_service_id uuid DEFAULT NULL, p_address_id uuid DEFAULT NULL,
    p_service_mode text DEFAULT 'in_person', p_caregiver_gender_preference text DEFAULT NULL)
  RETURNS TABLE (id uuid, full_name text, avatar_url text, bio_en text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.id, pr.full_name, pr.avatar_url, p.bio_en
    FROM public.providers p JOIN public.profiles pr ON pr.id = p.profile_id $$;
  REVOKE ALL ON FUNCTION public.search_marketplace_providers(uuid,uuid,text,text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.search_marketplace_providers(uuid,uuid,text,text) TO authenticated;

  CREATE FUNCTION public.marketplace_provider_details(
    p_provider_id uuid, p_address_id uuid DEFAULT NULL, p_service_mode text DEFAULT 'in_person')
  RETURNS TABLE (id uuid, full_name text, avatar_url text, bio_en text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
  BEGIN
    RETURN QUERY
    SELECT p.id, pr.full_name, pr.avatar_url, p.bio_en
    FROM public.providers p JOIN public.profiles pr ON pr.id = p.profile_id
    WHERE p.id = p_provider_id;
  END; $$;
  REVOKE ALL ON FUNCTION public.marketplace_provider_details(uuid,uuid,text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.marketplace_provider_details(uuid,uuid,text) TO authenticated;

  CREATE FUNCTION public.guest_search_marketplace_providers(p_zone_id uuid, p_service_id uuid DEFAULT NULL)
  RETURNS TABLE (id uuid, full_name text, avatar_url text, bio_en text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.id, pr.full_name, pr.avatar_url, p.bio_en
    FROM public.providers p JOIN public.profiles pr ON pr.id = p.profile_id $$;
  REVOKE ALL ON FUNCTION public.guest_search_marketplace_providers(uuid,uuid) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.guest_search_marketplace_providers(uuid,uuid) TO anon, authenticated;

  CREATE FUNCTION public.guest_marketplace_provider_details(p_provider_id uuid, p_zone_id uuid)
  RETURNS TABLE (id uuid, full_name text, avatar_url text, bio_en text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT g.* FROM public.guest_search_marketplace_providers(p_zone_id, NULL) g
    WHERE g.id = p_provider_id LIMIT 1 $$;
  REVOKE ALL ON FUNCTION public.guest_marketplace_provider_details(uuid,uuid) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.guest_marketplace_provider_details(uuid,uuid) TO anon, authenticated;
  COMMENT ON FUNCTION public.guest_marketplace_provider_details(uuid,uuid) IS 'guest card';

  CREATE FUNCTION public.guest_search_online_tutors(p_service_id uuid DEFAULT NULL)
  RETURNS TABLE (id uuid, full_name text, avatar_url text, bio_en text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.id, pr.full_name, pr.avatar_url, p.bio_en
    FROM public.providers p JOIN public.profiles pr ON pr.id = p.profile_id $$;
  REVOKE ALL ON FUNCTION public.guest_search_online_tutors(uuid) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.guest_search_online_tutors(uuid) TO anon, authenticated;

  CREATE FUNCTION public.booking_provider_card(p_booking_id uuid)
  RETURNS TABLE (provider_id uuid, full_name text, avatar_url text, rating_count bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.id, pr.full_name, pr.avatar_url, 0::bigint
    FROM public.bookings b
    JOIN public.providers p ON p.id = b.provider_id
    JOIN public.profiles pr ON pr.id = p.profile_id
    WHERE b.id = p_booking_id $$;
  REVOKE ALL ON FUNCTION public.booking_provider_card(uuid) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.booking_provider_card(uuid) TO authenticated;
`;

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    CREATE FUNCTION public.has_role(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE family_members (date_of_birth date NOT NULL);
    CREATE TABLE providers (id uuid, profile_id uuid, bio_en text);
    CREATE TABLE profiles (id uuid PRIMARY KEY, full_name text, avatar_url text, phone text);
    CREATE TABLE bookings (id uuid, customer_id uuid, provider_id uuid, status text, deleted_at timestamptz);
    CREATE TABLE booking_locations (booking_id uuid, area text, city text, zone_name_en text, zone_name_ar text);
    CREATE TABLE booking_family_member_snapshots (booking_id uuid, full_name text, date_of_birth date);

    -- profiles RLS as in the baseline migration (self select/update only).
    ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE ON profiles TO authenticated;
    CREATE POLICY profiles_self_select ON profiles FOR SELECT TO authenticated USING (auth.uid() = id);
    CREATE POLICY profiles_self_update ON profiles FOR UPDATE TO authenticated
      USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

    INSERT INTO providers VALUES ('${PROVIDER}', '${PROVIDER_USER}', 'Bio');
    INSERT INTO profiles (id, full_name) VALUES ('${CUSTOMER}', 'Customer'), ('${PROVIDER_USER}', 'Provider');
    INSERT INTO bookings VALUES ('${BOOKING}', '${CUSTOMER}', '${PROVIDER}', 'pending', null);
  `);
  const parties = readFileSync(
    "supabase/migrations/20261012100000_booking_parties_and_bookable_services.sql",
    "utf8",
  );
  await db.exec(
    parties.slice(
      0,
      parties.indexOf("CREATE OR REPLACE FUNCTION public.marketplace_provider_bookable_services"),
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261102141426_family_member_estimated_birth_date.sql",
      "utf8",
    ),
  );
  await db.exec(MARKETPLACE_STUBS);
  await db.exec(readFileSync(MIGRATION, "utf8"));
});
afterAll(() => db.close());

async function asUser(uid: string | null) {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  if (uid) await db.exec("SET ROLE authenticated");
}

async function styleOf(uid: string) {
  await db.exec("RESET ROLE");
  const { rows } = await db.query<{ avatar_style: string | null }>(
    "SELECT avatar_style FROM profiles WHERE id = $1",
    [uid],
  );
  return rows[0]?.avatar_style;
}

describe("profiles.avatar_style", () => {
  it("is NULL by default and accepts only male, female or initial", async () => {
    expect(await styleOf(CUSTOMER)).toBeNull();
    for (const value of ["male", "female", "initial", null]) {
      await db.query("UPDATE profiles SET avatar_style = $1 WHERE id = $2", [value, CUSTOMER]);
      expect(await styleOf(CUSTOMER)).toBe(value);
    }
    for (const value of ["Male", "neutral", "robot", ""]) {
      await expect(
        db.query("UPDATE profiles SET avatar_style = $1 WHERE id = $2", [value, CUSTOMER]),
      ).rejects.toThrow(/profiles_avatar_style_check/);
    }
  });

  it("lets a signed-in user change only their own row", async () => {
    await asUser(CUSTOMER);
    const own = await db.query("UPDATE profiles SET avatar_style = 'female' WHERE id = $1", [
      CUSTOMER,
    ]);
    expect(own.affectedRows).toBe(1);
    const other = await db.query("UPDATE profiles SET avatar_style = 'male' WHERE id = $1", [
      PROVIDER_USER,
    ]);
    expect(other.affectedRows).toBe(0);
    await asUser(null);
    expect(await styleOf(CUSTOMER)).toBe("female");
    expect(await styleOf(PROVIDER_USER)).toBeNull();
  });

  it("rejects an invalid value from the user too", async () => {
    await asUser(CUSTOMER);
    await expect(
      db.query("UPDATE profiles SET avatar_style = 'other' WHERE id = $1", [CUSTOMER]),
    ).rejects.toThrow(/profiles_avatar_style_check/);
    await asUser(null);
  });
});

describe("avatar_style next to avatar_url", () => {
  it("returns the other party's style in the chat and bookings RPC", async () => {
    await db.query("UPDATE profiles SET avatar_style = 'male' WHERE id = $1", [PROVIDER_USER]);
    await db.query("UPDATE profiles SET avatar_style = 'female' WHERE id = $1", [CUSTOMER]);
    await asUser(CUSTOMER);
    const customerView = await db.query<{ other_avatar_style: string | null }>(
      "SELECT * FROM booking_party_profiles_with_member_age($1::uuid[])",
      [[BOOKING]],
    );
    expect(customerView.rows).toHaveLength(1);
    expect(customerView.rows[0].other_avatar_style).toBe("male");
    await asUser(PROVIDER_USER);
    const providerView = await db.query<{ other_avatar_style: string | null }>(
      "SELECT * FROM booking_party_profiles_with_member_age($1::uuid[])",
      [[BOOKING]],
    );
    expect(providerView.rows[0].other_avatar_style).toBe("female");
    await asUser(null);
  });

  it("adds avatar_style to every marketplace and booking card function", async () => {
    await asUser(CUSTOMER);
    const calls = [
      "SELECT * FROM search_marketplace_providers()",
      `SELECT * FROM marketplace_provider_details('${PROVIDER}')`,
      `SELECT * FROM guest_search_marketplace_providers('${id(99)}')`,
      `SELECT * FROM guest_marketplace_provider_details('${PROVIDER}', '${id(99)}')`,
      "SELECT * FROM guest_search_online_tutors()",
      `SELECT * FROM booking_provider_card('${BOOKING}')`,
    ];
    for (const sql of calls) {
      const { rows } = await db.query<{ avatar_url: string | null; avatar_style: string | null }>(
        sql,
      );
      expect(rows, sql).toHaveLength(1);
      expect(rows[0], sql).toHaveProperty("avatar_url");
      expect(rows[0].avatar_style, sql).toBe("male");
    }
    await asUser(null);
  });

  it("keeps each function's grants and comment", async () => {
    const can = async (role: string, fn: string) =>
      (
        await db.query<{ ok: boolean }>("SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok", [
          role,
          fn,
        ])
      ).rows[0].ok;
    expect(await can("anon", "public.search_marketplace_providers(uuid,uuid,text,text)")).toBe(
      false,
    );
    expect(
      await can("authenticated", "public.search_marketplace_providers(uuid,uuid,text,text)"),
    ).toBe(true);
    expect(await can("anon", "public.marketplace_provider_details(uuid,uuid,text)")).toBe(false);
    expect(await can("anon", "public.guest_search_marketplace_providers(uuid,uuid)")).toBe(true);
    expect(await can("anon", "public.guest_marketplace_provider_details(uuid,uuid)")).toBe(true);
    expect(await can("anon", "public.guest_search_online_tutors(uuid)")).toBe(true);
    expect(await can("anon", "public.booking_provider_card(uuid)")).toBe(false);
    expect(await can("authenticated", "public.booking_provider_card(uuid)")).toBe(true);
    expect(await can("anon", "public.booking_party_profiles_with_member_age(uuid[])")).toBe(false);
    const { rows } = await db.query<{ c: string }>(
      "SELECT obj_description('public.guest_marketplace_provider_details(uuid,uuid)'::regprocedure, 'pg_proc') AS c",
    );
    expect(rows[0].c).toBe("guest card");
  });

  it("can run again without changing anything", async () => {
    await db.exec(readFileSync(MIGRATION, "utf8"));
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM regexp_matches(
         pg_get_functiondef('public.search_marketplace_providers(uuid,uuid,text,text)'::regprocedure),
         'avatar_style', 'g')`,
    );
    expect(rows[0].n).toBe(2);
  });
});
