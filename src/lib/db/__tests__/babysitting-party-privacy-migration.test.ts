import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createProviderLifecycleDb, queryRows } from "./provider-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

const MIGRATION = "20261231200000_babysitting_party_name_before_accept.sql";

let db: PGlite;

function defHash(def: string) {
  return createHash("sha256").update(def).digest("hex");
}

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("babysitting party privacy migration", () => {
  it("patches booking_party_profiles and rollback restores the prior body", async () => {
    const [row] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'booking_party_profiles' LIMIT 1`,
    );
    expect(row!.def).toContain("cat.slug = 'babysitting'");
    const patchedHash = defHash(row!.def);
    const marker =
      "AND NOT (\n          s.role = 'provider'\n          AND s.status = 'pending'::public.booking_status\n          AND cat.slug = 'babysitting'\n        )";
    const rolledBack = row!.def.replace(marker, "");
    expect(rolledBack).not.toContain("cat.slug = 'babysitting'");
    expect(defHash(rolledBack)).not.toBe(patchedHash);

    await db.exec(rolledBack);
    const [restored] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'booking_party_profiles' LIMIT 1`,
    );
    expect(defHash(restored!.def)).toBe(defHash(rolledBack));

    await db.exec(sanitizeMigrationForPglite(readMigrationFile(MIGRATION)));
    const [again] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'booking_party_profiles' LIMIT 1`,
    );
    expect(defHash(again!.def)).toBe(patchedHash);
  });
});