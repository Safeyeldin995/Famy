#!/usr/bin/env node
/**
 * Linux self-check before iOS simulator runs: LiveKit env, marketplace listings
 * for every tutor/service named in Maestro journeys, and a bookable Quran slot.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { fileURLToPath } from "node:url";
import { loadLocalCiEnv } from "../local-ci/env.mjs";
import { LOCAL_CI_PASSWORD, LOCAL_CI_STATE_DIR, LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";
import { firstQuranBookableSlotIso } from "./peek-quran-slot.mjs";

loadLocalCiEnv();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function assertLiveKitEnv() {
  for (const key of ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]) {
    if (!process.env[key]?.trim()) throw new Error(`missing ${key} in local-ci env`);
  }
}

function seedJson() {
  const file = path.resolve(root, LOCAL_CI_STATE_DIR, "seed.json");
  if (!fs.existsSync(file)) throw new Error(`${LOCAL_CI_STATE_DIR}/seed.json missing (run emulator-seed first)`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function customerClient() {
  const client = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email: LOCAL_CI_USERS.customer.email,
    password: LOCAL_CI_PASSWORD,
  });
  if (error) throw new Error(`customer sign-in: ${error.message}`);
  return client;
}

async function serviceId(client, slug) {
  const { data, error } = await client.from("services").select("id").eq("slug", slug).maybeSingle();
  if (error) throw new Error(`service ${slug}: ${error.message}`);
  if (!data?.id) throw new Error(`service missing: ${slug}`);
  return data.id;
}

async function defaultAddressId(client) {
  const { data: session, error: sErr } = await client.auth.getSession();
  if (sErr) throw new Error(`session: ${sErr.message}`);
  const userId = session.session?.user?.id;
  if (!userId) throw new Error("customer session missing");
  const { data, error } = await client
    .from("addresses")
    .select("id")
    .eq("user_id", userId)
    .eq("is_default", true)
    .maybeSingle();
  if (error) throw new Error(`default address: ${error.message}`);
  if (!data?.id) throw new Error("customer has no default address (emulator fixtures?)");
  return data.id;
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} client
 * @param {object} opts
 * @param {string} opts.label
 * @param {string} opts.serviceSlug
 * @param {"online"|"in_person"} opts.serviceMode
 * @param {RegExp} opts.namePattern
 * @param {string} [opts.addressId]
 */
async function assertMarketplaceHit(client, { label, serviceSlug, serviceMode, namePattern, addressId }) {
  const svcId = await serviceId(client, serviceSlug);
  const args = { p_service_id: svcId, p_service_mode: serviceMode };
  if (serviceMode === "in_person" && addressId) args.p_address_id = addressId;
  const { data, error } = await client.rpc("search_marketplace_providers", args);
  if (error) throw new Error(`${label}: search_marketplace_providers: ${error.message}`);
  const rows = data ?? [];
  const names = rows.map((r) => r.full_name).filter(Boolean);
  if (!rows.some((r) => namePattern.test(String(r.full_name ?? "")))) {
    throw new Error(`${label}: no provider matching ${namePattern} (got: ${names.join(", ") || "none"})`);
  }
  console.log(`[simulator-precheck] ${label}: ok (${names.find((n) => namePattern.test(n))})`);
}

async function run() {
  assertLiveKitEnv();
  console.log("[simulator-precheck] livekit env ok");

  const seed = seedJson();
  const client = await customerClient();
  const addressId = await defaultAddressId(client);

  await assertMarketplaceHit(client, {
    label: "languages online (complete booking)",
    serviceSlug: "language-learning",
    serviceMode: "online",
    namePattern: /سارة/,
  });

  await assertMarketplaceHit(client, {
    label: "quran online (#1059 / ios flows)",
    serviceSlug: "quran-lessons",
    serviceMode: "online",
    namePattern: /أمل/,
  });

  await assertMarketplaceHit(client, {
    label: "babysitting in_person (نهى)",
    serviceSlug: "hourly-babysitting",
    serviceMode: "in_person",
    addressId,
    namePattern: /نهى/,
  });

  await assertMarketplaceHit(client, {
    label: "elder care in_person (سناء)",
    serviceSlug: "elderly-companionship",
    serviceMode: "in_person",
    addressId,
    namePattern: /سناء/,
  });

  if (!seed.emulator?.providers?.quran) {
    throw new Error("emulator.providers.quran missing in seed.json");
  }

  const slot = await firstQuranBookableSlotIso();
  console.log("[simulator-precheck] quran bookable slot", slot.start_at);

  return { onlineSessionsOpen: true };
}

export async function simulatorPrecheck() {
  return run();
}

if (process.argv[1]?.endsWith("simulator-precheck.mjs")) {
  run()
    .then(() => {
      console.log("[simulator-precheck] all checks passed");
      process.exit(0);
    })
    .catch((err) => {
      console.error(`[simulator-precheck] ${err.message || err}`);
      process.exit(1);
    });
}