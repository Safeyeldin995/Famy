#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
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

if (failed) process.exit(1);
console.log(`[release-gate] Maestro flows OK (${REQUIRED.length}); emulator journeys OK (${journeyCount})`);