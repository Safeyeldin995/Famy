import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { createProviderLifecycleDb, queryRows } from "./provider-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

const MIGRATION = "20261231170000_babysitting_home_supervision_match.sql";

const V_ANCHOR =
  "    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n";

const V_NEW =
  `${V_ANCHOR}` +
  `    IF v_bs_details IS NOT NULL AND v_bs_details->>'home_presence' = 'alone'\n` +
  `       AND p_supervision_mode IS DISTINCT FROM 'cameras' THEN\n` +
  `      RAISE EXCEPTION 'BOOKING_BABYSITTING_SUPERVISION_MISMATCH: Home presence does not match supervision mode.'\n` +
  `        USING ERRCODE = '23514';\n` +
  `    END IF;\n`;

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

describe("babysitting home supervision migration", () => {
  it("patches create_booking with alone-only mismatch and rollback restores the prior body", async () => {
    const [row] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'create_booking' LIMIT 1`,
    );
    expect(row!.def).toContain("BOOKING_BABYSITTING_SUPERVISION_MISMATCH");
    expect(row!.def).toContain(V_NEW);
    expect(row!.def).not.toContain(
      "family_present'\n       AND p_supervision_mode IS DISTINCT FROM 'adult_present'",
    );

    const patchedHash = defHash(row!.def);
    const rolledBack = row!.def.replace(V_NEW, V_ANCHOR);
    expect(rolledBack).not.toContain("BOOKING_BABYSITTING_SUPERVISION_MISMATCH");
    expect(defHash(rolledBack)).not.toBe(patchedHash);

    await db.exec(rolledBack);
    const [restored] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'create_booking' LIMIT 1`,
    );
    expect(defHash(restored!.def)).toBe(defHash(rolledBack));

    await db.exec(sanitizeMigrationForPglite(readMigrationFile(MIGRATION)));
    const [again] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'create_booking' LIMIT 1`,
    );
    expect(defHash(again!.def)).toBe(patchedHash);
  });
});