#!/usr/bin/env node
import fs from "node:fs";
import { KNOWN_QA_PROJECT_REF } from "./qa-identity.mjs";
import { verifyApkQaIdentity } from "./maestro-apk-qa-inspect.mjs";

const apkPath = process.argv[2];
const allowCiLocal = process.argv.includes("--allow-ci-local");
if (!apkPath || !fs.existsSync(apkPath)) {
  console.error("[maestro] Usage: node qa/verify-maestro-apk-qa.mjs <path-to.apk>");
  process.exit(1);
}

const result = verifyApkQaIdentity(apkPath, { allowCiLocal });
if (!result.ok) {
  console.error(result.message);
  process.exit(1);
}

console.log(
  result.backend === "ci-local"
    ? "[maestro] APK targets the loopback CI stack (10.0.2.2), not Production."
    : `[maestro] APK QA identity OK (${KNOWN_QA_PROJECT_REF}) in decompressed assets.`,
);