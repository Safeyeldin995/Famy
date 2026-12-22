import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Test helper (not a test): reads the latest definitions of the onboarding SQL functions so
// the shared client lists can be checked against the server.
const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../supabase/migrations",
);

/** Body of the latest migration's CREATE OR REPLACE FUNCTION public.<name>. */
export function latestFunctionBody(name: string): { file: string; body: string } {
  const marker = `FUNCTION public.${name}(`;
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files.reverse()) {
    const sql = readFileSync(path.join(migrationsDir, file), "utf8");
    const start = sql.lastIndexOf(`CREATE OR REPLACE ${marker}`);
    if (start < 0) continue;
    const open = sql.indexOf("AS $$", start);
    const close = sql.indexOf("$$;", open + 5);
    return { file, body: sql.slice(start, close) };
  }
  throw new Error(`No migration defines public.${name}`);
}

/** Every code provider_onboarding_requirements can add to its missing list. */
export function serverRequirementCodes(): string[] {
  const { body } = latestFunctionBody("provider_onboarding_requirements");
  const codes = [...body.matchAll(/array_append\(v_missing,\s*'([a-z_]+)'\)/g)].map((m) => m[1]);
  return [...new Set(codes)].sort();
}

/** Sections provider_save_onboarding_section still saves while the application is reviewed. */
export function reviewDeferredSections(): string[] {
  const { body } = latestFunctionBody("provider_save_onboarding_section");
  const match = body.match(
    /v_deferred\s*:=\s*v_provider\.onboarding_status IN \('SUBMITTED', 'UNDER_REVIEW'\)\s*AND p_section IN \(([^)]*)\)/,
  );
  if (!match) throw new Error("provider_save_onboarding_section: deferred sections not found");
  return [...match[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
}
