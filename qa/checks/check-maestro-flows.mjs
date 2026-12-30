#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { launchesWithoutPermissions } from "./maestro-launch-permissions.mjs";

const FLOWS_DIR = path.resolve(process.cwd(), "mobile/maestro/flows");
const REQUIRED = [
  "01-customer-sign-in.yaml",
  "02-in-person-booking-request.yaml",
  "03-online-lesson-happy-path.yaml",
  "04-customer-cancel-fee-windows.yaml",
  "05-provider-cancel-wallet.yaml",
  "06-report-problem.yaml",
];

let failed = false;
for (const file of REQUIRED) {
  const full = path.join(FLOWS_DIR, file);
  if (!fs.existsSync(full)) {
    console.error(`[release-gate] Missing Maestro flow: ${file}`);
    failed = true;
    continue;
  }
  const raw = fs.readFileSync(full, "utf8");
  if (!raw.includes("appId:")) {
    console.error(`[release-gate] Invalid Maestro flow (missing appId): ${file}`);
    failed = true;
  }
  if (/optional:\s*true/.test(raw)) {
    console.error(`[release-gate] Flow must not use optional steps: ${file}`);
    failed = true;
  }
}

// Emulator journeys (mobile-maestro.yml, backend ci-local). Unlike the release
// gate above they may use optional steps for data-dependent screens, but every
// file must be a Maestro flow, every runFlow target must exist, and every flow
// the workflow lists must exist.
const JOURNEYS_DIR = path.resolve(process.cwd(), "mobile/maestro/journeys");
const WORKFLOW = path.resolve(process.cwd(), ".github/workflows/mobile-maestro.yml");
let journeyCount = 0;
if (fs.existsSync(JOURNEYS_DIR)) {
  for (const file of fs.readdirSync(JOURNEYS_DIR).filter((f) => f.endsWith(".yaml"))) {
    journeyCount += 1;
    const raw = fs.readFileSync(path.join(JOURNEYS_DIR, file), "utf8");
    if (!raw.includes("appId:")) {
      console.error(`[maestro] Journey missing appId: ${file}`);
      failed = true;
    }
    // Maestro grants every permission when launchApp does not name them, so the app could never ask.
    for (const line of launchesWithoutPermissions(raw)) {
      console.error(`[maestro] ${file}:${line}: launchApp must say which permissions it sets`);
      failed = true;
    }
    for (const match of raw.matchAll(/runFlow:\s*(?:\n\s*file:\s*)?([\w.-]+\.yaml)/g)) {
      if (!fs.existsSync(path.join(JOURNEYS_DIR, match[1]))) {
        console.error(`[maestro] ${file} runs a missing flow: ${match[1]}`);
        failed = true;
      }
    }
  }
  if (fs.existsSync(WORKFLOW)) {
    const workflow = fs.readFileSync(WORKFLOW, "utf8");
    const listed = [/all="(10-[^"]+)"/, /push="(29-[^"]+)"/]
      .flatMap((list) => workflow.match(list)?.[1]?.split(/\s+/) ?? [])
      // A server check in qa/maestro/run-emulator-flows.sh, not a Maestro flow.
      .filter((name) => name !== "29-push-receipts");
    for (const name of listed) {
      if (!fs.existsSync(path.join(JOURNEYS_DIR, `${name}.yaml`))) {
        console.error(`[maestro] mobile-maestro.yml lists a missing journey: ${name}`);
        failed = true;
      }
    }
  }
}

/** Flows touched by mobile-ios-simulator.yml / iOS-only Maestro helpers (syntax via Maestro 2.14). */
const IOS_SIMULATOR_FLOW_SYNTAX = [
  "13-sign-up-code.yaml",
  "14-four-doors.yaml",
  "16-cancel-shows-fee.yaml",
  "17-payment-screen.yaml",
  "20-provider-screens.yaml",
  "23-add-child.yaml",
  "_android-back.yaml",
  "_android-hide-keyboard.yaml",
  "_ios-back.yaml",
  "_ios-decline-keyboard.yaml",
  "_ios-dismiss-keyboard.yaml",
  "_ios-dismiss-open-prompt.yaml",
  "_ios-open-link.yaml",
  "_ios-report-keyboard.yaml",
  "_ios-vacation-keyboard.yaml",
  "ios-1059-screens-part1.yaml",
  "ios-1059-screens-part2a.yaml",
  "ios-1059-screens-part2b.yaml",
  "ios-complete-01-request.yaml",
  "ios-complete-02-provider.yaml",
  "ios-complete-03-pay-chat.yaml",
  "ios-complete-04-review.yaml",
  "ios-complete-05-pay.yaml",
  "ios-complete-05-request2.yaml",
  "ios-complete-06-cancel-refund.yaml",
  "ios-complete-07-provider-done.yaml",
];

const maestroBin = process.env.MAESTRO_BIN || "maestro";
const maestroProbe = spawnSync(maestroBin, ["--version"], { encoding: "utf8", timeout: 15_000 });
const maestroReady = maestroProbe.status === 0;
let syntaxOk = 0;
if (!maestroReady) {
  console.log(
    `[maestro] skipping check-syntax (${maestroBin} not on PATH; install Maestro 2.14 locally or on the iOS simulator workflow)`,
  );
} else {
  for (const file of IOS_SIMULATOR_FLOW_SYNTAX) {
    const full = path.join(JOURNEYS_DIR, file);
    if (!fs.existsSync(full)) {
      console.error(`[maestro] iOS simulator flow missing for syntax check: ${file}`);
      failed = true;
      continue;
    }
    const check = spawnSync(maestroBin, ["check-syntax", "--format", "TEXT", full], {
      encoding: "utf8",
      timeout: 60_000,
    });
    if (check.status !== 0) {
      console.error(check.stdout || check.stderr || `[maestro] check-syntax failed: ${file}`);
      failed = true;
    } else {
      syntaxOk += 1;
    }
  }
}

if (failed) process.exit(1);
const syntaxNote = maestroReady ? `iOS simulator syntax OK (${syntaxOk})` : "iOS simulator syntax skipped (no Maestro CLI)";
console.log(
  `[release-gate] Maestro flows OK (${REQUIRED.length}); emulator journeys OK (${journeyCount}); ${syntaxNote}`,
);