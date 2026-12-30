#!/usr/bin/env node
/**
 * Linux self-check: run maestro-db.mjs commands against local Supabase (E2E stack).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalCiEnv } from "../local-ci/env.mjs";
import { LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";
import { firstQuranBookableSlotIso } from "./peek-quran-slot.mjs";
import { simulatorPrecheck } from "./simulator-precheck.mjs";

loadLocalCiEnv();

await simulatorPrecheck();
console.log("[maestro-db.integration] simulator precheck ok");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const helper = path.join(root, "qa/ios-simulator/maestro-db.mjs");
const phone = LOCAL_CI_USERS.customer.phone;
const peerPhone = process.env.CI_PEER_CUSTOMER_PHONE ?? LOCAL_CI_USERS.parentNoDob.phone;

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

let bookingId = run("latest-booking", phone);
run("provider-confirm-booking", bookingId);
run("simulate-payment", bookingId);
run("pay-with-wallet", bookingId);
run("complete-online-lesson", bookingId);

run("customer-quran-book", phone);
bookingId = run("latest-booking", phone);
run("provider-confirm-booking", bookingId);
run("simulate-payment", bookingId);
run("pay-with-wallet", bookingId);
run("shift-start", bookingId, "90");

const paid = Number(run("booking-payment-amount", bookingId));
const fee = Number(run("booking-cancellation-fee", phone, bookingId));
const expectedRefund = Math.round((paid - fee) * 100) / 100;

const before = Number(run("wallet-available", phone));
run("customer-cancel-booking", phone, bookingId);
const after = Number(run("wallet-available", phone));
const delta = Math.round((after - before) * 100) / 100;

if (delta !== expectedRefund) {
  throw new Error(
    `wallet refund mismatch: before=${before} after=${after} delta=${delta} expected=${expectedRefund} (paid=${paid} fee=${fee})`,
  );
}
console.log("[maestro-db.integration] cancel refund ok", { before, after, delta, expectedRefund });

console.log("[maestro-db.integration] all checks passed");