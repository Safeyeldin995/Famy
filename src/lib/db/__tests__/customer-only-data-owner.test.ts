import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createMigrationReplayDb, replayAllMigrations } from "./migration-replay.harness";

// 20261221100000_customer_only_data_owner_guard.sql: customer-only rows
// (family_members, addresses, favorites, customer_education_profiles) may only
// belong to a pure customer account. Every write here runs as the real user
// (role authenticated + JWT sub), so RLS and the owner trigger both apply.

const customerId = "00000000-0000-4000-8000-00000000c101";
const providerUserId = "00000000-0000-4000-8000-00000000c102";
const adminId = "00000000-0000-4000-8000-00000000c103";
const legacyOwnerId = "00000000-0000-4000-8000-00000000c104";
const otherProviderUserId = "00000000-0000-4000-8000-00000000c105";

const REFUSED = { code: "42501", message: "Customer identity required" };

let db: PGlite;
let favoriteProviderId: string;

async function asUser<T>(userId: string, run: () => Promise<T>): Promise<T> {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await db.query("SELECT set_config('request.jwt.claim.role', 'authenticated', false)");
  await db.query("SELECT set_config('request.jwt.claim.aal', 'aal2', false)");
  await db.exec("SET ROLE authenticated");
  try {
    return await run();
  } finally {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
    await db.query("SELECT set_config('request.jwt.claim.role', '', false)");
  }
}

async function setRoles(userId: string, roles: string[]) {
  await db.query("DELETE FROM public.user_roles WHERE user_id = $1::uuid", [userId]);
  for (const role of roles) {
    await db.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1::uuid, $2)", [
      userId,
      role,
    ]);
  }
}

const insertMember = (ownerId: string, name = "Child") =>
  db.query<{ id: string }>(
    `INSERT INTO public.family_members (customer_id, full_name, relationship, date_of_birth)
     VALUES ($1::uuid, $2, 'son', DATE '2016-05-01') RETURNING id`,
    [ownerId, name],
  );

const insertAddress = (ownerId: string) =>
  db.query<{ id: string }>(
    `INSERT INTO public.addresses (user_id, label, line1, city, area, lat, lng, is_default)
     VALUES ($1::uuid, 'home', 'Test street 1', 'Giza', 'Sheikh Zayed', 30.03, 30.98, false) RETURNING id`,
    [ownerId],
  );

const insertFavorite = (ownerId: string) =>
  db.query<{ id: string }>(
    `INSERT INTO public.favorites (user_id, provider_id) VALUES ($1::uuid, $2::uuid) RETURNING id`,
    [ownerId, favoriteProviderId],
  );

const insertEducation = (ownerId: string) =>
  db.query(`INSERT INTO public.customer_education_profiles (customer_id) VALUES ($1::uuid)`, [
    ownerId,
  ]);

beforeAll(async () => {
  db = await createMigrationReplayDb();
  await replayAllMigrations(db);
  await db.exec(`
    ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb;
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${customerId}', '{"signup_role":"customer"}'::jsonb),
      ('${providerUserId}', '{"signup_role":"provider"}'::jsonb),
      ('${adminId}', '{}'::jsonb),
      ('${legacyOwnerId}', '{"signup_role":"customer"}'::jsonb),
      ('${otherProviderUserId}', '{"signup_role":"provider"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;
  `);
  await setRoles(customerId, ["customer"]);
  await setRoles(providerUserId, ["provider"]);
  await setRoles(adminId, ["admin"]);
  await setRoles(legacyOwnerId, ["customer"]);
  await setRoles(otherProviderUserId, ["provider"]);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO public.providers (
       profile_id, bio_en, bio_ar, years_experience, hourly_rate, city, country, languages
     ) VALUES ($1, '', '', 2, 120, 'Cairo', 'EG', ARRAY[]::text[]) RETURNING id`,
    [otherProviderUserId],
  );
  favoriteProviderId = rows[0]!.id;
  await db.query(
    `INSERT INTO public.zones (id, name_en, name_ar, is_active, boundary_type, polygon, travel_fee)
     VALUES ($1, 'Sheikh Zayed', 'الشيخ زايد', true, 'polygon', $2::jsonb, 0)
     ON CONFLICT (id) DO UPDATE SET polygon = EXCLUDED.polygon, is_active = true`,
    [
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      JSON.stringify([
        { lat: 30.0685, lng: 30.9325 },
        { lat: 30.0881, lng: 30.9723 },
        { lat: 30.0391, lng: 31.0383 },
        { lat: 30.0097, lng: 30.982 },
      ]),
    ],
  );
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe("is_pure_customer", () => {
  it("is true only for a customer with no provider or admin role", async () => {
    const check = async (id: string) =>
      (await db.query<{ ok: boolean }>("SELECT public.is_pure_customer($1::uuid) AS ok", [id]))
        .rows[0]?.ok;
    expect(await check(customerId)).toBe(true);
    expect(await check(providerUserId)).toBe(false);
    expect(await check(adminId)).toBe(false);
  });

  it("is not callable through the API", async () => {
    await expect(
      asUser(customerId, () => db.query("SELECT public.is_pure_customer($1::uuid)", [customerId])),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("a pure customer keeps full use of their own rows", () => {
  it("family_members: insert, update, soft delete (the only delete path)", async () => {
    await asUser(customerId, async () => {
      const id = (await insertMember(customerId)).rows[0]!.id;
      await db.query("UPDATE public.family_members SET full_name = 'Renamed' WHERE id = $1", [id]);
      await db.query("UPDATE public.family_members SET is_active = false WHERE id = $1", [id]);
      const { rows } = await db.query<{ full_name: string; is_active: boolean }>(
        "SELECT full_name, is_active FROM public.family_members WHERE id = $1",
        [id],
      );
      expect(rows).toEqual([{ full_name: "Renamed", is_active: false }]);
    });
  });

  it("addresses: insert, update, delete", async () => {
    await asUser(customerId, async () => {
      const id = (await insertAddress(customerId)).rows[0]!.id;
      await db.query(
        "UPDATE public.addresses SET label = 'work', is_default = true WHERE id = $1",
        [id],
      );
      expect(
        (await db.query("SELECT label FROM public.addresses WHERE id = $1", [id])).rows,
      ).toEqual([{ label: "work" }]);
      await db.query("DELETE FROM public.addresses WHERE id = $1", [id]);
      expect(
        (await db.query("SELECT 1 FROM public.addresses WHERE id = $1", [id])).rows,
      ).toHaveLength(0);
    });
  });

  it("favorites: insert, delete (no UPDATE grant on this table)", async () => {
    await asUser(customerId, async () => {
      const id = (await insertFavorite(customerId)).rows[0]!.id;
      await db.query("DELETE FROM public.favorites WHERE id = $1", [id]);
      expect(
        (await db.query("SELECT 1 FROM public.favorites WHERE id = $1", [id])).rows,
      ).toHaveLength(0);
    });
  });

  it("customer_education_profiles: insert, update", async () => {
    await asUser(customerId, async () => {
      await insertEducation(customerId);
      await db.query(
        "UPDATE public.customer_education_profiles SET updated_at = now() WHERE customer_id = $1",
        [customerId],
      );
      expect(
        (
          await db.query(
            "SELECT 1 FROM public.customer_education_profiles WHERE customer_id = $1",
            [customerId],
          )
        ).rows,
      ).toHaveLength(1);
    });
  });
});

describe.each([
  ["provider", providerUserId],
  ["admin", adminId],
])("a %s account cannot own customer-only rows", (_label, userId) => {
  it("family_members insert → 42501", async () => {
    await expect(asUser(userId, () => insertMember(userId))).rejects.toMatchObject(REFUSED);
  });
  it("addresses insert → 42501", async () => {
    await expect(asUser(userId, () => insertAddress(userId))).rejects.toMatchObject(REFUSED);
  });
  it("favorites insert → 42501", async () => {
    await expect(asUser(userId, () => insertFavorite(userId))).rejects.toMatchObject(REFUSED);
  });
  it("customer_education_profiles insert → 42501", async () => {
    await expect(asUser(userId, () => insertEducation(userId))).rejects.toMatchObject(REFUSED);
  });
});

describe("admin support writes", () => {
  it("an admin edits a real customer's family member through the admin policy", async () => {
    const memberId = (await asUser(customerId, () => insertMember(customerId, "Support kid")))
      .rows[0]!.id;
    await asUser(adminId, async () => {
      const { rows } = await db.query<{ full_name: string }>(
        "UPDATE public.family_members SET full_name = 'Fixed by support' WHERE id = $1 RETURNING full_name",
        [memberId],
      );
      expect(rows).toEqual([{ full_name: "Fixed by support" }]);
    });
  });

  it("an admin can add a family member for a real customer", async () => {
    const { rows } = await asUser(adminId, () => insertMember(customerId, "Added by support"));
    expect(rows).toHaveLength(1);
  });

  it("an admin cannot move a customer's family member to itself", async () => {
    const memberId = (await asUser(customerId, () => insertMember(customerId, "Not yours")))
      .rows[0]!.id;
    await expect(
      asUser(adminId, () =>
        db.query("UPDATE public.family_members SET customer_id = $1 WHERE id = $2", [
          adminId,
          memberId,
        ]),
      ),
    ).rejects.toMatchObject(REFUSED);
  });

  it("an admin cannot write customer_education_profiles owned by itself", async () => {
    await expect(asUser(adminId, () => insertEducation(adminId))).rejects.toMatchObject(REFUSED);
  });
});

describe("existing rows owned by a non-pure-customer stay usable by their owner", () => {
  it("can still be read, edited and deleted by that owner", async () => {
    // Rows created while the account was a customer, before it became provider-only
    // (the one family_members row in Production is in this state).
    const memberId = (await asUser(legacyOwnerId, () => insertMember(legacyOwnerId, "Legacy")))
      .rows[0]!.id;
    const addressId = (await asUser(legacyOwnerId, () => insertAddress(legacyOwnerId))).rows[0]!.id;
    await setRoles(legacyOwnerId, ["provider"]);

    await asUser(legacyOwnerId, async () => {
      expect(
        (await db.query("SELECT full_name FROM public.family_members WHERE id = $1", [memberId]))
          .rows,
      ).toEqual([{ full_name: "Legacy" }]);
      // family_members delete is the soft deactivate.
      await db.query("UPDATE public.family_members SET is_active = false WHERE id = $1", [
        memberId,
      ]);
      expect(
        (await db.query("SELECT is_active FROM public.family_members WHERE id = $1", [memberId]))
          .rows,
      ).toEqual([{ is_active: false }]);

      expect(
        (await db.query("SELECT 1 FROM public.addresses WHERE id = $1", [addressId])).rows,
      ).toHaveLength(1);
      await db.query("DELETE FROM public.addresses WHERE id = $1", [addressId]);
      expect(
        (await db.query("SELECT 1 FROM public.addresses WHERE id = $1", [addressId])).rows,
      ).toHaveLength(0);

      // But a new row is refused.
      await expect(insertMember(legacyOwnerId)).rejects.toMatchObject(REFUSED);
    });
  });
});

describe("every writer is held to the rule, not only the API", () => {
  it("a service-side insert for a provider is refused too", async () => {
    await expect(insertAddress(providerUserId)).rejects.toMatchObject(REFUSED);
  });

  it("save_customer_setup refuses a provider", async () => {
    await expect(
      asUser(providerUserId, () =>
        db.query("SELECT public.save_customer_setup($1, $2::jsonb, NULL)", [
          "Provider name",
          JSON.stringify({ street: "Test street", city: "Giza", area: "Dokki", lat: 30, lng: 31 }),
        ]),
      ),
    ).rejects.toMatchObject(REFUSED);
  });
});
