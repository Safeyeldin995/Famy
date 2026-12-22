#!/usr/bin/env node
/**
 * SQL contract guard (PO plan, Phase 2).
 *
 * Critical SQL functions each have a contract test file in
 * src/lib/db/__tests__/contracts/ that lists every rule the function enforces.
 *
 * 1. List check (always): every watched function has its contract file, and the
 *    file's rule inventory names the function.
 * 2. Diff check (CI): when a new or changed migration redefines a watched
 *    function (CREATE [OR REPLACE] FUNCTION, DROP FUNCTION, or an in-place
 *    'public.<name>(' regprocedure patch), the function's contract file must be
 *    changed in the same diff. Base: origin/$GITHUB_BASE_REF on pull requests,
 *    HEAD~1 otherwise (CI fails when that base is missing). CONTRACT_CHANGED_FILES (newline-separated) overrides the
 *    diff for local runs and tests.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const DIR = "src/lib/db/__tests__/contracts";
export const CONTRACTS = {
  create_booking: `${DIR}/create-booking.contract.test.ts`,
  tg_validate_booking_service: `${DIR}/create-booking.contract.test.ts`,
  tg_validate_booking_transition: `${DIR}/booking-transitions.contract.test.ts`,
  tg_lock_commission_regular_percent: `${DIR}/booking-transitions.contract.test.ts`,
  tg_validate_payment_capture: `${DIR}/payment-capture.contract.test.ts`,
  provider_review_manual_payment: `${DIR}/payment-capture.contract.test.ts`,
  paymob_apply_transaction_webhook: `${DIR}/payment-capture.contract.test.ts`,
  cancel_booking: `${DIR}/wallet-refunds.contract.test.ts`,
  credit_customer_wallet_customer_cancelled: `${DIR}/wallet-refunds.contract.test.ts`,
  credit_customer_wallet_provider_cancelled: `${DIR}/wallet-refunds.contract.test.ts`,
  admin_refund_booking_to_wallet: `${DIR}/wallet-refunds.contract.test.ts`,
  admin_record_payment_refund: `${DIR}/wallet-refunds.contract.test.ts`,
  provider_busy_ranges: `${DIR}/provider-busy-ranges.contract.test.ts`,
  booking_scheduling_settings: `${DIR}/booking-scheduling-settings.contract.test.ts`,
  request_reschedule: `${DIR}/reschedule.contract.test.ts`,
  respond_reschedule: `${DIR}/reschedule.contract.test.ts`,
  assert_reschedule_slot: `${DIR}/reschedule.contract.test.ts`,
  booking_payment_block_reason: `${DIR}/pay-after-accept.contract.test.ts`,
  booking_can_accept_payment: `${DIR}/pay-after-accept.contract.test.ts`,
  assert_booking_can_accept_payment: `${DIR}/pay-after-accept.contract.test.ts`,
  tg_guard_payment_writes: `${DIR}/pay-after-accept.contract.test.ts`,
  customer_apply_wallet_at_checkout: `${DIR}/pay-after-accept.contract.test.ts`,
  paymob_reserve_checkout: `${DIR}/pay-after-accept.contract.test.ts`,
};

export function redefinedFunctions(sql) {
  const found = new Set();
  for (const name of Object.keys(CONTRACTS)) {
    const re = new RegExp(
      `(FUNCTION\\s+(IF\\s+EXISTS\\s+)?(public\\.)?"?${name}"?\\s*\\()|('public\\.${name}\\()`,
      "i",
    );
    if (re.test(sql)) found.add(name);
  }
  return [...found];
}

function realGit(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/**
 * Files changed in this diff, or null when there is no diff base.
 * In CI (env.CI set) a missing base is an error: enforcement must never be
 * skipped silently. Locally it is a warning and only the list check runs.
 */
export function changedFiles(env = process.env, git = realGit) {
  if (env.CONTRACT_CHANGED_FILES !== undefined) {
    return env.CONTRACT_CHANGED_FILES.split("\n").map((s) => s.trim()).filter(Boolean);
  }
  const base = env.GITHUB_BASE_REF;
  try {
    let range;
    if (base) {
      git(["fetch", "--quiet", "--depth=1", "origin", base]);
      range = ["FETCH_HEAD", "HEAD"];
    } else {
      git(["rev-parse", "--verify", "--quiet", "HEAD~1"]);
      range = ["HEAD~1", "HEAD"];
    }
    return git(["diff", "--name-only", "--diff-filter=AMR", ...range]).split("\n").filter(Boolean);
  } catch (error) {
    const why = `no diff base (${base ? `origin/${base}` : "HEAD~1"}): ${String(error?.message ?? error).split("\n")[0]}`;
    if (env.CI) {
      throw new Error(
        `contract guard: ${why}. CI must give the checkout enough history (fetch-depth: 2) so the guard can run.`,
      );
    }
    console.warn(`contract guard: ${why}; list check only.`);
    return null;
  }
}

function main() {
  const errors = [];
  for (const [fn, file] of Object.entries(CONTRACTS)) {
    if (!existsSync(file)) errors.push(`${fn}: contract file ${file} is missing`);
    else if (!readFileSync(file, "utf8").includes(fn)) errors.push(`${fn}: ${file} does not name it in its rule inventory`);
  }

  let files;
  try {
    files = changedFiles();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (files) {
    const touched = new Set(files);
    for (const f of files.filter((p) => /^supabase\/migrations\/.+\.sql$/.test(p))) {
      if (!existsSync(f)) continue;
      for (const fn of redefinedFunctions(readFileSync(f, "utf8"))) {
        if (!touched.has(CONTRACTS[fn])) {
          errors.push(
            `${f} redefines ${fn}, but ${CONTRACTS[fn]} is not changed in this diff. ` +
              "Re-check every rule in the contract file against the new body and update it (add a case for any new rule).",
          );
        }
      }
    }
  }

  if (errors.length) {
    console.error("SQL contract guard failed:\n- " + errors.join("\n- "));
    process.exit(1);
  }
  console.log(`SQL contract guard OK (${Object.keys(CONTRACTS).length} functions${files ? `, ${files.length} changed files` : ""}).`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
