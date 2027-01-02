#!/usr/bin/env node
/**
 * Idempotent catalog prep for whole-journey CI (#1075). Runs once before the Playwright
 * job, not between journey steps. Ensures every active service is offered in every active
 * zone (admin catalog setting), matching what production enables before providers sign up.
 */
import { createClient } from "@supabase/supabase-js";
import { loadLocalCiEnv } from "./env.mjs";

loadLocalCiEnv();
const db = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data: zones, error: zErr } = await db.from("zones").select("id").eq("is_active", true);
  if (zErr) throw zErr;
  const { data: services, error: sErr } = await db.from("services").select("id").eq("is_active", true);
  if (sErr) throw sErr;
  const rows = (zones ?? []).flatMap((z) => (services ?? []).map((s) => ({ zone_id: z.id, service_id: s.id })));
  const { error } = await db.from("zone_services").upsert(rows, { onConflict: "zone_id,service_id", ignoreDuplicates: true });
  if (error) throw error;
  console.log(`[whole-journey-prep] zone_services OK (${rows.length} pairs)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});