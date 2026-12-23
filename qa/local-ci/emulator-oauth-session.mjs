#!/usr/bin/env node
/**
 * Emulator runs only (mobile-maestro.yml, backend ci-local), after
 * emulator-auth-aliases.mjs.
 *
 * Mints a real Supabase session for a seeded user on the throwaway loopback
 * stack, so the 27-oauth-callback-session journey can open
 * famy://auth/callback#access_token=…&refresh_token=… exactly as Supabase
 * redirects after Google sign-in (implicit flow), and 28-oauth-callback-no-pending
 * can prove a bare link (no sign-in started in the app) signs nobody in.
 * A real Google login needs a person with a Google account; this proves
 * everything after the redirect.
 *
 * Usage: node qa/local-ci/emulator-oauth-session.mjs [customer|tutor]  (default customer)
 *
 * Prints one line, "<access_token> <refresh_token>", on stdout and nothing
 * else. loadLocalCiEnv refuses any non-loopback stack, so it can never mint a
 * session on QA or Production.
 */
import { createClient } from "@supabase/supabase-js";
import { loadLocalCiEnv } from "./env.mjs";
import { LOCAL_CI_PASSWORD, LOCAL_CI_USERS, aliasEmailForLocalPhone } from "./fixtures.mjs";

const role = process.argv[2] ?? "customer";
if (role !== "customer" && role !== "tutor") {
  console.error(`[emulator] unknown role "${role}" (use customer or tutor)`);
  process.exit(1);
}

loadLocalCiEnv();

const client = createClient(
  process.env.LOCAL_SUPABASE_URL,
  process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: { autoRefreshToken: false, persistSession: false },
  },
);
const { data, error } = await client.auth.signInWithPassword({
  email: aliasEmailForLocalPhone(LOCAL_CI_USERS[role].phone),
  password: LOCAL_CI_PASSWORD,
});
if (error || !data.session) {
  console.error(
    `[emulator] could not mint the ${role} session: ${error?.message ?? "no session"}`,
  );
  process.exit(1);
}
process.stdout.write(`${data.session.access_token} ${data.session.refresh_token}\n`);
