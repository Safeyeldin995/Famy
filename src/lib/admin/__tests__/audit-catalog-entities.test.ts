/**
 * B4: every table wired to tg_audit_changes() must have an admin audit-log label
 * in Arabic and English (not the generic "سجل بالمنصة" / "a platform record").
 */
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

let db: PGlite;
let auditedTables: string[] = [];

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
  expect(auditedTables.length).toBeGreaterThan(10);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("adminCatalog.entities matches audited tables from migrations", () => {
  it("lists every tg_audit_changes table with explicit Arabic and English names", () => {
    const missingAr: string[] = [];
    const missingEn: string[] = [];
    const genericAr: string[] = [];
    const genericEn: string[] = [];

    for (const table of auditedTables) {
      const labelAr = entityLabel(ar as unknown as CatalogLocale, table);
      const labelEn = entityLabel(en as unknown as CatalogLocale, table);
      if (!labelAr) missingAr.push(table);
      else if (labelAr === OTHER_AR) genericAr.push(table);
      if (!labelEn) missingEn.push(table);
      else if (labelEn === OTHER_EN) genericEn.push(table);
    }

    expect(
      { missingAr, missingEn, genericAr, genericEn, auditedTables },
      "add adminCatalog.entities.<table> in ar.ts and en.ts for each audited table",
    ).toEqual({
      missingAr: [],
      missingEn: [],
      genericAr: [],
      genericEn: [],
      auditedTables,
    });
  });
});
