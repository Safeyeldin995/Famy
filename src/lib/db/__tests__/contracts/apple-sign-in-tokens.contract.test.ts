/**
 * Contract: public.apple_sign_in_tokens (Sign in with Apple refresh tokens, issue #509).
 *
 * Latest definition:
 *   apple_sign_in_tokens .. 20261220100000_apple_sign_in_tokens.sql
 *
 * The table is a table, not a function, so qa/checks/check-contract-coverage.mjs has
 * nothing to register; this file still lists every rule the table enforces.
 *
 * Rule inventory (rule -> test):
 *  apple_sign_in_tokens
 *   T1 RLS is on and the table has no policies ...... "rule: RLS is enabled with no policies"
 *   T2 a normal user cannot read tokens, not even their own
 *                                                     "rule: a normal user cannot read tokens"
 *   T3 a normal user cannot write tokens ............ "rule: a normal user cannot insert, update or delete tokens"
 *   T4 guests cannot read or write .................. "rule: anon cannot read or write tokens"
 *   T5 no privileges for PUBLIC, anon, authenticated, even with Supabase's default grants
 *                                                     "rule: no table privileges for PUBLIC, anon or authenticated"
 *   T6 service_role reads, writes and deletes ....... "rule: service_role can store, read and delete a token"
 *   T7 one token per user ........................... "rule: one row per user"
 *   T8 token and client id must be non-empty ........ "rule: empty token or client id is rejected"
 *   T9 the row goes when the auth user is deleted ... "rule: row is removed with the auth user"
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createMigrationReplayDb, replayAllMigrations } from "../migration-replay.harness";
import { queryRows, tryAsAnon, tryAsUser } from "../booking-lifecycle.harness";
import { tryAsService } from "./contract.harness";

const OWNER = "00000000-0000-0000-0000-0000000a9901";
const OTHER = "00000000-0000-0000-0000-0000000a9902";
const DOOMED = "00000000-0000-0000-0000-0000000a9903";
const TABLE = "public.apple_sign_in_tokens";

describe("apple_sign_in_tokens contract", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigrationReplayDb();
    // Mirror Supabase: new public tables get ALL for anon and authenticated by
    // default, so the migration's REVOKEs are what keeps the table private.
    await db.exec(`
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
    `);
    await replayAllMigrations(db);
    await db.exec(`
      ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb;
      INSERT INTO auth.users (id) VALUES ('${OWNER}'), ('${OTHER}'), ('${DOOMED}') ON CONFLICT (id) DO NOTHING;
      INSERT INTO ${TABLE} (user_id, refresh_token, client_id)
      VALUES ('${OWNER}', 'owner-apple-refresh', 'com.famy.app'),
             ('${OTHER}', 'other-apple-refresh', 'com.famy.app');
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.close();
  });

  it("rule: RLS is enabled with no policies", async () => {
    const rows = await queryRows<{ rls: boolean; policies: number }>(
      db,
      `SELECT c.relrowsecurity AS rls,
              (SELECT count(*)::int FROM pg_policies p
                WHERE p.schemaname = 'public' AND p.tablename = 'apple_sign_in_tokens') AS policies
         FROM pg_class c WHERE c.oid = '${TABLE}'::regclass`,
    );
    expect(rows[0]).toEqual({ rls: true, policies: 0 });
  });

  it("rule: a normal user cannot read tokens", async () => {
    const own = await tryAsUser(
      db,
      OWNER,
      `SELECT refresh_token FROM ${TABLE} WHERE user_id = $1`,
      [OWNER],
    );
    expect(own.ok).toBe(false);
    expect(own.error).toMatch(/permission denied/i);
    const others = await tryAsUser(db, OWNER, `SELECT refresh_token FROM ${TABLE}`);
    expect(others.ok).toBe(false);
  });

  it("rule: a normal user cannot insert, update or delete tokens", async () => {
    const insert = await tryAsUser(
      db,
      OWNER,
      `INSERT INTO ${TABLE} (user_id, refresh_token, client_id) VALUES ($1, 'x', 'y')
       ON CONFLICT (user_id) DO UPDATE SET refresh_token = 'x'`,
      [OWNER],
    );
    expect(insert.ok).toBe(false);
    const update = await tryAsUser(
      db,
      OWNER,
      `UPDATE ${TABLE} SET refresh_token = 'x' WHERE user_id = $1`,
      [OWNER],
    );
    expect(update.ok).toBe(false);
    const del = await tryAsUser(db, OWNER, `DELETE FROM ${TABLE} WHERE user_id = $1`, [OWNER]);
    expect(del.ok).toBe(false);
    const still = await queryRows<{ refresh_token: string }>(
      db,
      `SELECT refresh_token FROM ${TABLE} WHERE user_id = $1`,
      [OWNER],
    );
    expect(still).toEqual([{ refresh_token: "owner-apple-refresh" }]);
  });

  it("rule: anon cannot read or write tokens", async () => {
    expect((await tryAsAnon(db, `SELECT refresh_token FROM ${TABLE}`)).ok).toBe(false);
    expect(
      (
        await tryAsAnon(
          db,
          `INSERT INTO ${TABLE} (user_id, refresh_token, client_id) VALUES ($1, 'x', 'y')`,
          [DOOMED],
        )
      ).ok,
    ).toBe(false);
    expect((await tryAsAnon(db, `DELETE FROM ${TABLE}`)).ok).toBe(false);
  });

  it("rule: no table privileges for PUBLIC, anon or authenticated", async () => {
    const rows = await queryRows<{ grantee: string; privilege_type: string }>(
      db,
      `SELECT grantee, privilege_type FROM information_schema.role_table_grants
        WHERE table_schema = 'public' AND table_name = 'apple_sign_in_tokens'
          AND grantee IN ('PUBLIC', 'anon', 'authenticated')`,
    );
    expect(rows).toEqual([]);
    const flags = await queryRows<{ anon: boolean; authed: boolean; service: boolean }>(
      db,
      `SELECT has_table_privilege('anon', '${TABLE}', 'SELECT') AS anon,
              has_table_privilege('authenticated', '${TABLE}', 'SELECT') AS authed,
              has_table_privilege('service_role', '${TABLE}', 'SELECT') AS service`,
    );
    expect(flags[0]).toEqual({ anon: false, authed: false, service: true });
  });

  it("rule: service_role can store, read and delete a token", async () => {
    const write = await tryAsService(
      db,
      `INSERT INTO ${TABLE} (user_id, refresh_token, client_id) VALUES ($1, 'doomed-refresh', 'com.famy.app')
       RETURNING user_id`,
      [DOOMED],
    );
    expect(write.ok).toBe(true);
    const read = await tryAsService(db, `SELECT refresh_token FROM ${TABLE} WHERE user_id = $1`, [
      DOOMED,
    ]);
    expect(read.rows).toEqual([{ refresh_token: "doomed-refresh" }]);
    const del = await tryAsService(
      db,
      `DELETE FROM ${TABLE} WHERE user_id = $1 RETURNING user_id`,
      [DOOMED],
    );
    expect(del.rows).toEqual([{ user_id: DOOMED }]);
  });

  it("rule: one row per user", async () => {
    const dup = await tryAsService(
      db,
      `INSERT INTO ${TABLE} (user_id, refresh_token, client_id) VALUES ($1, 'second', 'com.famy.app')`,
      [OWNER],
    );
    expect(dup.ok).toBe(false);
    expect(dup.error).toMatch(/duplicate key/i);
  });

  it("rule: empty token or client id is rejected", async () => {
    const emptyToken = await tryAsService(
      db,
      `INSERT INTO ${TABLE} (user_id, refresh_token, client_id) VALUES ($1, '', 'com.famy.app')`,
      [DOOMED],
    );
    expect(emptyToken.ok).toBe(false);
    const emptyClient = await tryAsService(
      db,
      `INSERT INTO ${TABLE} (user_id, refresh_token, client_id) VALUES ($1, 'r', '')`,
      [DOOMED],
    );
    expect(emptyClient.ok).toBe(false);
  });

  it("rule: row is removed with the auth user", async () => {
    await db.exec(`
      INSERT INTO ${TABLE} (user_id, refresh_token, client_id) VALUES ('${DOOMED}', 'gone-soon', 'com.famy.app');
      DELETE FROM auth.users WHERE id = '${DOOMED}';
    `);
    const rows = await queryRows(db, `SELECT 1 FROM ${TABLE} WHERE user_id = $1`, [DOOMED]);
    expect(rows).toEqual([]);
  });
});
