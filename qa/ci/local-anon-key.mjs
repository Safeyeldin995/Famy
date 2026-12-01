#!/usr/bin/env node
/**
 * Prints the anon key of a default `supabase start` stack.
 *
 * The Supabase CLI signs its local development keys with a fixed, public
 * development secret, so the anon key is the same on every machine. This lets
 * the emulator APK (built in mobile-apk.yml) and the stack started later in
 * mobile-maestro.yml agree without passing anything between workflows.
 * mobile-maestro.yml compares this value with `supabase status` before running.
 *
 * Not a secret: it only works against a loopback development stack.
 */
import crypto from "node:crypto";

export const LOCAL_SUPABASE_DEV_JWT_SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

export function localAnonKey() {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iss: "supabase-demo", role: "anon", exp: 1983812996 }));
  const signature = crypto
    .createHmac("sha256", LOCAL_SUPABASE_DEV_JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.stdout.write(localAnonKey());
}
