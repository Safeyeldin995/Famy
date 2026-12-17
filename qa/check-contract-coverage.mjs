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
 *    HEAD~1 otherwise. CONTRACT_CHANGED_FILES (newline-separated) overrides the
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

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function changedFiles() {
  if (process.env.CONTRACT_CHANGED_FILES !== undefined) {
    return process.env.CONTRACT_CHANGED_FILES.split("\n").map((s) => s.trim()).filter(Boolean);
  }
  try {
    const base = process.env.GITHUB_BASE_REF;
    if (base) {
      git(["fetch", "--quiet", "--depth=1", "origin", base]);
      return git(["diff", "--name-only", "--diff-filter=AMR", "FETCH_HEAD", "HEAD"]).split("\n").filter(Boolean);
    }
    return git(["diff", "--name-only", "--diff-filter=AMR", "HEAD~1", "HEAD"]).split("\n").filter(Boolean);
  } catch (error) {
    console.warn(`contract guard: no diff base (${error.message.split("\n")[0]}); list check only.`);
    return null;
  }
}

function main() {
  const errors = [];
  for (const [fn, file] of Object.entries(CONTRACTS)) {
    if (!existsSync(file)) errors.push(`${fn}: contract file ${file} is missing`);
    else if (!readFileSync(file, "utf8").includes(fn)) errors.push(`${fn}: ${file} does not name it in its rule inventory`);
  }

  const files = changedFiles();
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
