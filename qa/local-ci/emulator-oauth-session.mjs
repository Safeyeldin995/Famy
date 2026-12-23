#!/usr/bin/env node
/**
 * Emulator runs only (mobile-maestro.yml, backend ci-local), after
 * emulator-auth-aliases.mjs.
 *
 * Mints a real Supabase session for the seeded customer on the throwaway
 * loopback stack, so the 27-oauth-callback-session journey can open
 * famy://auth/callback#access_token=…&refresh_token=… exactly as Supabase
 * redirects after Google sign-in (implicit flow). A real Google login needs a
 * person with a Google account; this proves everything after the redirect.
 *
 * Prints one line, "<access_token> <refresh_token>", on stdout and nothing
 * else. loadLocalCiEnv refuses any non-loopback stack, so it can never mint a
 * session on QA or Production.
 */
import { createClient } from "@supabase/supabase-js";
import { loadLocalCiEnv } from "./env.mjs";
import { LOCAL_CI_PASSWORD, LOCAL_CI_USERS, aliasEmailForLocalPhone } from "./fixtures.mjs";

loadLocalCiEnv();

const client = createClient(
  process.env.LOCAL_SUPABASE_URL,
  process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: { autoRefreshToken: false, persistSession: false },
  },
);
const { data, error } = await client.auth.signInWithPassword({
  email: aliasEmailForLocalPhone(LOCAL_CI_USERS.customer.phone),
  password: LOCAL_CI_PASSWORD,
});
if (error || !data.session) {
  console.error(
    `[emulator] could not mint the customer session: ${error?.message ?? "no session"}`,
  );
  process.exit(1);
}
process.stdout.write(`${data.session.access_token} ${data.session.refresh_token}\n`);
