import { afterEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  applySupabaseDefaultPrivileges,
  createDisposableDb,
  IDS,
  readMigration,
  seedIdentities,
  tryAsUser,
} from "./babysitting-capabilities-harness";

let db: PGlite | undefined;

afterEach(async () => {
  await db?.close();
  db = undefined;
});

describe("provider_incidents is admin-only", () => {
  it("refuses an authenticated insert after the migration", async () => {
    db = await createDisposableDb();
    await applySupabaseDefaultPrivileges(db);
    await seedIdentities(db);
    await db.exec(`
      CREATE TABLE public.provider_incidents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        provider_id uuid NOT NULL,
        reported_by uuid,
        kind text NOT NULL
      );
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.provider_incidents TO authenticated;
      ALTER TABLE public.provider_incidents ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "users can report incidents" ON public.provider_incidents
        FOR INSERT WITH CHECK (auth.uid() = reported_by);
    `);
    const insert = `INSERT INTO public.provider_incidents (provider_id, reported_by, kind) VALUES ($1, $2, 'x')`;
    const before = await tryAsUser(db, IDS.customer, insert, [IDS.provider, IDS.customer]);
    expect(before.ok).toBe(true);

    await db.exec(readMigration("20261212230000_provider_incidents_admin_only.sql"));
    const after = await tryAsUser(db, IDS.customer, insert, [IDS.provider, IDS.customer]);
    expect(after.ok).toBe(false);
  });
});
