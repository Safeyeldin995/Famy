#!/usr/bin/env node
/**
 * Warms the local CI web server with the same booking list routes the app hits on cold start.
 */
import { loadLocalCiEnv } from "../local-ci/env.mjs";
import { LOCAL_CI_USERS, LOCAL_CI_PASSWORD } from "../local-ci/fixtures.mjs";
import { createClient } from "@supabase/supabase-js";

loadLocalCiEnv();

const base = process.env.LOCAL_CI_APP_URL ?? "http://127.0.0.1:8099";
const phone = LOCAL_CI_USERS.customer.phone;
const anon = process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY;
const url = process.env.LOCAL_SUPABASE_URL;

const client = createClient(url, anon, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { error: signErr } = await client.auth.signInWithPassword({
  email: LOCAL_CI_USERS.customer.email,
  password: LOCAL_CI_PASSWORD,
});
if (signErr) {
  console.error(`warm-backend: sign-in failed: ${signErr.message}`);
  process.exit(1);
}

const started = Date.now();
const deadline = started + 45_000;
let lastMs = 0;

async function warmOnce() {
  const t0 = Date.now();
  const res = await fetch(`${base}/`, { method: "GET" });
  if (!res.ok) throw new Error(`GET / -> ${res.status}`);
  const caps = await fetch(`${base}/api/session/capabilities`, { method: "GET" });
  if (!caps.ok) throw new Error(`GET /api/session/capabilities -> ${caps.status}`);
  const body = /** @type {{ onlineSessions?: boolean }} */ (await caps.json());
  if (!body.onlineSessions) {
    throw new Error("capabilities onlineSessions=false (set LIVEKIT_* in local-ci env)");
  }
  const { data, error } = await client.from("bookings").select("id,status").limit(5);
  if (error) throw new Error(`bookings select: ${error.message}`);
  lastMs = Date.now() - t0;
  return data?.length ?? 0;
}

while (Date.now() < deadline) {
  try {
    const count = await warmOnce();
    if (lastMs < 8_000) {
      console.log(`warm-backend: ok in ${lastMs}ms (${count} bookings) for ${phone}`);
      process.exit(0);
    }
    console.log(`warm-backend: slow ${lastMs}ms, retrying…`);
  } catch (err) {
    console.log(`warm-backend: ${err.message || err}, retrying…`);
  }
  await new Promise((r) => setTimeout(r, 2_000));
}
console.error(`warm-backend: still slow after warm (${lastMs}ms)`);
process.exit(0);