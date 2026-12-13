import { afterEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readMigration } from "./account-deletion.harness";

const DELETED = "00000000-0000-0000-0000-0000000000d1";
const ACTIVE = "00000000-0000-0000-0000-0000000000a1";

describe("free deleted account identifiers backfill", () => {
  let db: PGlite | undefined;
  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it("frees email and phone only for deleted accounts", async () => {
    db = new PGlite();
    await db.exec(`
      CREATE SCHEMA auth;
      DO $$ BEGIN
        CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
      END $$;
      CREATE TABLE auth.users (
        id uuid PRIMARY KEY, email text, phone text, phone_confirmed_at timestamptz,
        banned_until timestamptz, raw_user_meta_data jsonb, updated_at timestamptz
      );
      CREATE TABLE auth.identities (
        id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid, provider text,
        provider_id text, identity_data jsonb, updated_at timestamptz
      );
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, deleted_at timestamptz);
      INSERT INTO public.profiles VALUES ('${DELETED}', now()), ('${ACTIVE}', NULL);
      INSERT INTO auth.users VALUES
        ('${DELETED}', 'phone-201000000001@famio.local', '201000000001', now(), now() + interval '100 years', '{"phone":"201000000001"}', now()),
        ('${ACTIVE}', 'phone-201000000002@famio.local', '201000000002', now(), NULL, '{"phone":"201000000002"}', now());
      INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
        ('${DELETED}', 'email', 'phone-201000000001@famio.local', '{"email":"phone-201000000001@famio.local"}'),
        ('${DELETED}', 'phone', '201000000001', '{"phone":"201000000001"}'),
        ('${ACTIVE}', 'email', 'phone-201000000002@famio.local', '{"email":"phone-201000000002@famio.local"}'),
        ('${ACTIVE}', 'phone', '201000000002', '{"phone":"201000000002"}');
    `);
    await db.exec(readMigration("20261213120000_free_deleted_account_identifiers.sql"));

    const users = (
      await db.query<{ id: string; email: string; phone: string | null; banned: boolean }>(
        `SELECT id, email, phone, banned_until IS NOT NULL AS banned FROM auth.users ORDER BY id`,
      )
    ).rows;
    const del = users.find((u) => u.id === DELETED)!;
    const act = users.find((u) => u.id === ACTIVE)!;
    expect(del.email).toBe(`deleted-${DELETED}@famio.local`);
    expect(del.phone).toBeNull();
    expect(del.banned).toBe(true);
    expect(act.email).toBe("phone-201000000002@famio.local");
    expect(act.phone).toBe("201000000002");

    const ids = (
      await db.query<{ user_id: string; provider: string; provider_id: string }>(
        `SELECT user_id, provider, provider_id FROM auth.identities`,
      )
    ).rows;
    expect(ids.filter((i) => i.user_id === DELETED)).toEqual([
      { user_id: DELETED, provider: "email", provider_id: `deleted-${DELETED}@famio.local` },
    ]);
    expect(ids.filter((i) => i.user_id === ACTIVE)).toHaveLength(2);

    // Re-running is a no-op error-free (idempotent).
    await db.query(`SELECT public.scrub_deleted_auth_identities('${DELETED}')`);
    await expect(
      db.query(`SELECT public.scrub_deleted_auth_identities('${ACTIVE}')`),
    ).rejects.toThrow();
  });
});
