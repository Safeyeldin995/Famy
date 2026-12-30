#!/usr/bin/env node
/**
 * Linux self-check: run maestro-db.mjs commands against local Supabase (E2E stack).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalCiEnv } from "../local-ci/env.mjs";
import { LOCAL_CI_USERS, LOCAL_CI_EMULATOR_USERS } from "../local-ci/fixtures.mjs";
import { firstQuranBookableSlotIso } from "./peek-quran-slot.mjs";

loadLocalCiEnv();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const helper = path.join(root, "qa/ios-simulator/maestro-db.mjs");
const phone = LOCAL_CI_USERS.customer.phone;
const peerPhone = process.env.CI_PEER_CUSTOMER_PHONE ?? LOCAL_CI_EMULATOR_USERS.parentNoDob.phone;

function run(cmd, ...args) {
  const result = spawnSync(process.execPath, [helper, cmd, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, CI_PEER_CUSTOMER_PHONE: peerPhone },
  });
  const out = (result.stdout || "").trim();
  const err = (result.stderr || "").trim();
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed (${result.status}): ${err || out}`);
  }
  return out;
}

const slot = await firstQuranBookableSlotIso();
console.log("[maestro-db.integration] slot", slot.start_at);

run("credit-customer", phone, "800");

const held = run("hold-peer-quran-slot", slot.start_at);
if (held !== slot.start_at) {
  throw new Error(`hold-peer returned ${held}, expected ${slot.start_at}`);
}

const refused = run("try-customer-quran-book", phone, slot.start_at);
if (refused !== "refused") {
  throw new Error(`expected refused after peer hold, got: ${refused}`);
}
console.log("[maestro-db.integration] refused-slot ok");

const slot2 = await firstQuranBookableSlotIso();
run("customer-quran-book", phone, slot2.start_at);

const bookingId = run("latest-booking", phone);
run("simulate-payment", bookingId);
run("pay-with-wallet", bookingId);
run("complete-online-lesson", bookingId);

run("customer-quran-book", phone);
const bookingId2 = run("latest-booking", phone);
run("shift-start", bookingId2, "90");
const before = run("wallet-available", phone);
run("set-status", bookingId2, "cancelled");
run("wallet-available", phone);
console.log("[maestro-db.integration] wallet before cancel", before);

console.log("[maestro-db.integration] all checks passed");