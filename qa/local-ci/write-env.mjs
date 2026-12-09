#!/usr/bin/env node
/**
 * Writes .env.local-ci from the running local Supabase stack.
 * Values are the local stack's well-known development keys; nothing is printed.
 */
import fs from "node:fs";
import path from "node:path";
import {
  buildLocalCiEnv,
  LOCAL_CI_CI_VITE_ENV_FILE,
  LOCAL_CI_ENV_FILE,
  parseEnvText,
  readSupabaseStatus,
} from "./env.mjs";

const env = { ...buildLocalCiEnv(readSupabaseStatus()) };
const ciViteFile = path.resolve(process.cwd(), LOCAL_CI_CI_VITE_ENV_FILE);
if (fs.existsSync(ciViteFile)) {
  Object.assign(env, parseEnvText(fs.readFileSync(ciViteFile, "utf8")));
}
const body = Object.entries(env)
  .map(([key, value]) => `${key}=${value}`)
  .join("\n");
fs.writeFileSync(path.resolve(process.cwd(), LOCAL_CI_ENV_FILE), `${body}\n`, { mode: 0o600 });

/** Vite loads VITE_* from .env.production.local on `vite build` (shell export alone is easy to miss in CI). */
const viteProdBody = Object.entries(env)
  .filter(([key]) => key.startsWith("VITE_"))
  .map(([key, value]) => `${key}=${value}`)
  .join("\n");
fs.writeFileSync(path.resolve(process.cwd(), ".env.production.local"), `${viteProdBody}\n`, {
  mode: 0o600,
});

console.log(`[local-ci] wrote ${LOCAL_CI_ENV_FILE} for ${env.LOCAL_SUPABASE_URL}`);
