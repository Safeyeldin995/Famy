/**
 * B4: every table wired to tg_audit_changes() and every entity written directly
 * to audit_logs must have an admin audit-log label in Arabic and English.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import {
  createProviderLifecycleDb,
  queryRows,
} from "@/lib/db/__tests__/provider-lifecycle.harness";

type CatalogLocale = { adminCatalog: { entities: Record<string, string> } };

const OTHER_AR = (ar as unknown as CatalogLocale).adminCatalog.entities.other;
const OTHER_EN = (en as unknown as CatalogLocale).adminCatalog.entities.other;

function entityLabel(locale: CatalogLocale, table: string): string | undefined {
  return locale.adminCatalog.entities[table];
}

/** Entity literals in INSERT INTO public.audit_logs (not TG_TABLE_NAME / trigger copies). */
function directAuditEntitiesFromMigrations(): string[] {
  const dir = join(process.cwd(), "supabase/migrations");
  const entities = new Set<string>();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".sql")) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    if (!sql.includes("INSERT INTO public.audit_logs")) continue;

    for (const match of sql.matchAll(
      /'(?:admin|system)',\s*'(?:[a-z][a-z0-9_]+)',\s*'([a-z][a-z0-9_]+)'/g,
    )) {
      entities.add(match[1]);
    }
    for (const match of sql.matchAll(
      /NULL,\s*'system',\s*'(?:[a-z][a-z0-9_]+)',\s*'([a-z][a-z0-9_]+)'/g,
    )) {
      entities.add(match[1]);
    }
    for (const match of sql.matchAll(
      /auth\.uid\(\),\s*'system',\s*'(?:[a-z][a-z0-9_]+)',\s*'([a-z][a-z0-9_]+)'/g,
    )) {
      entities.add(match[1]);
    }
    for (const match of sql.matchAll(/'account_anonymized',\s*'([a-z][a-z0-9_]+)'/g)) {
      entities.add(match[1]);
    }
  }
  return [...entities].sort();
}

let db: PGlite;
let auditedTables: string[] = [];
let directEntities: string[] = [];

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  const rows = await queryRows<{ table_name: string }>(
    db,
    `SELECT DISTINCT c.relname AS table_name
     FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE n.nspname = 'public'
       AND NOT t.tgisinternal
       AND p.proname = 'tg_audit_changes'
     ORDER BY 1`,
  );
  auditedTables = rows.map((r) => r.table_name);
  directEntities = directAuditEntitiesFromMigrations();
  expect(auditedTables.length).toBeGreaterThan(10);
  expect(directEntities).toContain("provider_incidents");
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("adminCatalog.entities matches audited tables from migrations", () => {
  it("lists every trigger-audited and direct-write entity with explicit Arabic and English names", () => {
    const allEntities = [...new Set([...auditedTables, ...directEntities])].sort();
    const missingAr: string[] = [];
    const missingEn: string[] = [];
    const genericAr: string[] = [];
    const genericEn: string[] = [];

    for (const table of allEntities) {
      const labelAr = entityLabel(ar as unknown as CatalogLocale, table);
      const labelEn = entityLabel(en as unknown as CatalogLocale, table);
      if (!labelAr) missingAr.push(table);
      else if (labelAr === OTHER_AR) genericAr.push(table);
      if (!labelEn) missingEn.push(table);
      else if (labelEn === OTHER_EN) genericEn.push(table);
    }

    expect(
      { missingAr, missingEn, genericAr, genericEn, allEntities, directEntities },
      "add adminCatalog.entities.<table> in ar.ts and en.ts for each audited table and direct audit entity",
    ).toEqual({
      missingAr: [],
      missingEn: [],
      genericAr: [],
      genericEn: [],
      allEntities,
      directEntities,
    });
  });
});