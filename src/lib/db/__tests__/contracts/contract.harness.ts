/**
 * Shared helpers for the SQL contract files in this folder.
 *
 * A contract file lists every rule one critical SQL function enforces, one
 * `it("rule: …")` per rule. A migration that redefines the function must keep
 * its contract file green (qa/checks/check-contract-coverage.mjs enforces that the
 * file is touched in the same PR).
 */
import type { PGlite } from "@electric-sql/pglite";
import { asServiceRole, queryRows } from "../booking-lifecycle.harness";

export type TryResult = { ok: boolean; error?: string; rows?: Record<string, unknown>[] };

/** Runs SQL with auth.uid() = NULL as service_role (system / cron / webhook path). */
export async function tryAsService(db: PGlite, sql: string, params?: unknown[]): Promise<TryResult> {
  try {
    const rows = await asServiceRole(db, () => queryRows(db, sql, params));
    return { ok: true, rows };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Temporarily replaces one helper function in the throwaway test database so a
 * single guard can be reached without building a large fixture. The original
 * definition is restored afterwards. Test databases only.
 */
export async function withStub<T>(
  db: PGlite,
  signature: string,
  replacementSql: string,
  fn: () => Promise<T>,
): Promise<T> {
  const original = (
    await queryRows<{ def: string }>(db, "SELECT pg_get_functiondef($1::regprocedure) AS def", [signature])
  )[0]?.def;
  if (!original) throw new Error(`no function ${signature}`);
  await db.exec(replacementSql);
  try {
    return await fn();
  } finally {
    await db.exec(original);
  }
}

export async function serviceIdBySlug(db: PGlite, slug: string): Promise<string> {
  const id = (await queryRows<{ id: string }>(db, "SELECT id FROM public.services WHERE slug = $1", [slug]))[0]?.id;
  if (!id) throw new Error(`expected service ${slug} after migration replay`);
  return id;
}
