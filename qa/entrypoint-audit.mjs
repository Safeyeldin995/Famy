import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** @typedef {"pure-library" | "safe-readonly-cli" | "remote-read-cli" | "destructive-cli" | "wrapper-cli"} EntrypointClass */

/** @type {Record<string, EntrypointClass>} */
export const QA_ENTRYPOINT_CLASSIFICATION = {
  "baseline-repair/baseline-repair-args.mjs": "pure-library",
  "baseline-repair/baseline-repair-fingerprint.mjs": "pure-library",
  "baseline-repair/baseline-repair-planner.mjs": "pure-library",
  "baseline-repair/baseline-repair.mjs": "destructive-cli",
  "admin-client.mjs": "pure-library",
  "authenticated-client.mjs": "pure-library",
  "cleanup-args.mjs": "pure-library",
  "cleanup.mjs": "destructive-cli",
  "cli-entrypoint.mjs": "pure-library",
  "containment/containment-args.mjs": "pure-library",
  "containment/containment-booking-caller.mjs": "pure-library",
  "containment/containment-booking-lifecycle.mjs": "pure-library",
  "containment/containment-core.mjs": "pure-library",
  "containment/containment-fingerprint.mjs": "pure-library",
  "containment/containment-identity.mjs": "pure-library",
  "containment/containment-integration.mjs": "pure-library",
  "containment/containment-planner.mjs": "pure-library",
  "containment/containment.mjs": "destructive-cli",
  "env-guard.mjs": "pure-library",
  "env.mjs": "pure-library",
  "entrypoint-audit.mjs": "pure-library",
  "list-users-paginated.mjs": "pure-library",
  "maestro-apk-qa-inspect.mjs": "pure-library",
  "load-qa-env.mjs": "pure-library",
  "orphan-recovery.mjs": "pure-library",
  "playwright-webserver-env.mjs": "pure-library",
  "preflight.mjs": "safe-readonly-cli",
  "pr67-babysitting-qa-packet.mjs": "pure-library",
  "babysitting-teardown-plan.mjs": "pure-library",
  "pr67-babysitting-teardown-resume.mjs": "destructive-cli",
  "qa-classification.mjs": "pure-library",
  "qa-identity.mjs": "pure-library",
  "read-e2e-otp.mjs": "pure-library",
  "registry.mjs": "pure-library",
  "restoration-registry.mjs": "pure-library",
  "spawn-child.mjs": "pure-library",
  "run-with-qa-env.mjs": "wrapper-cli",
  "runtime-identity-build.mjs": "pure-library",
  "runtime-identity-fetch.mjs": "pure-library",
  "teardown/teardown-audit-design.mjs": "pure-library",
  "teardown/teardown-core.mjs": "pure-library",
  "teardown/teardown-errors.mjs": "pure-library",
  "teardown/teardown-fk-contract.mjs": "pure-library",
  "teardown/teardown-fk-plan.mjs": "pure-library",
  "teardown/teardown-operations.mjs": "pure-library",
  "teardown/teardown-outcomes.mjs": "pure-library",
  "teardown/teardown-plan-normalize.mjs": "pure-library",
  "teardown/teardown-planner.mjs": "pure-library",
  "teardown/teardown-recovery-classify.mjs": "pure-library",
  "teardown/teardown-retained-services.mjs": "pure-library",
  "teardown/teardown-row-locators.mjs": "pure-library",
  "teardown/teardown-terminal-disable.mjs": "pure-library",
  "teardown/teardown-user-lifecycle.mjs": "pure-library",
  "teardown/teardown-verification.mjs": "pure-library",
  "verify-onboarding-privileges.mjs": "remote-read-cli",
  "verify-residue.mjs": "remote-read-cli",
  "vitest-otp-global-setup.mjs": "pure-library",
};

/** CLI modules that must not execute on import. */
export const QA_CLI_GUARD_REQUIRED = [
  "baseline-repair/baseline-repair.mjs",
  "cleanup.mjs",
  "containment/containment.mjs",
  "pr67-babysitting-teardown-resume.mjs",
  "preflight.mjs",
  "verify-residue.mjs",
  "run-with-qa-env.mjs",
  "verify-onboarding-privileges.mjs",
];

/**
 * Folders (relative to qa/) whose `.mjs` modules are audited. Registry keys
 * above are paths relative to qa/ (for example `teardown/teardown-core.mjs`).
 */
export const QA_ENTRYPOINT_DIRS = [
  "",
  "baseline-repair",
  "checks",
  "containment",
  "scripts",
  "teardown",
  "zone-deactivation",
];

/**
 * @param {string} [qaRoot]
 */
export function auditQaEntrypoints(qaRoot) {
  const root = qaRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)));
  const files = QA_ENTRYPOINT_DIRS.flatMap((dir) =>
    fs
      .readdirSync(path.join(root, dir))
      .filter((name) => name.endsWith(".mjs") && !name.startsWith("."))
      .map((name) => (dir ? `${dir}/${name}` : name)),
  ).sort();

  /** @type {Array<{ file: string; classification: EntrypointClass; guardRequired: boolean; hasGuard: boolean; hasExportedMain: boolean }>} */
  const rows = [];

  for (const file of files) {
    const classification = QA_ENTRYPOINT_CLASSIFICATION[file] ?? "pure-library";
    const guardRequired = QA_CLI_GUARD_REQUIRED.includes(file);
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const hasGuard =
      source.includes("runCliIfDirect(import.meta.url") ||
      source.includes("isDirectExecution(import.meta.url");
    const hasExportedMain = /export (async )?function main/.test(source);
    rows.push({ file, classification, guardRequired, hasGuard, hasExportedMain });
  }

  return rows;
}

/**
 * Required CLI modules that the audit never scanned, for example because they
 * live outside `QA_ENTRYPOINT_DIRS` or were renamed. A module that is not
 * scanned cannot be checked, so it must fail the audit instead of passing
 * silently.
 *
 * @param {Array<{ file: string }>} rows
 * @param {readonly string[]} [required]
 */
export function findUnscannedRequiredModules(rows, required = QA_CLI_GUARD_REQUIRED) {
  const scanned = new Set(rows.map((row) => row.file));
  return required.filter((file) => !scanned.has(file));
}

/**
 * @param {string} [qaRoot]
 * @param {readonly string[]} [required] Defaults to `QA_CLI_GUARD_REQUIRED`.
 */
export function assertQaCliGuards(qaRoot, required = QA_CLI_GUARD_REQUIRED) {
  const rows = auditQaEntrypoints(qaRoot);
  const unscanned = findUnscannedRequiredModules(rows, required);
  if (unscanned.length) {
    throw new Error(
      `[qa-entrypoint-audit] required CLI module not found in the scanned folders (${QA_ENTRYPOINT_DIRS.map((dir) => dir || "qa/").join(", ")}): ${unscanned.join(", ")}. Move it into a scanned folder or add its folder to QA_ENTRYPOINT_DIRS.`,
    );
  }
  const violations = rows.filter(
    (row) => required.includes(row.file) && (!row.hasGuard || !row.hasExportedMain),
  );
  if (violations.length) {
    throw new Error(
      `[qa-entrypoint-audit] missing CLI guard or exported main: ${violations.map((v) => v.file).join(", ")}`,
    );
  }
}
