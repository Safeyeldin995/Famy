import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkArabicDialect } from "./ar-dialect.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const DIALECT_CHECK_TARGETS = {
  sourcePaths: [
    "src/lib/i18n/locales/ar.ts",
    "src/lib/email/notificationEmailTemplate.ts",
    "src/lib/email/parentGuardianEmail.server.ts",
    "src/routes/api.notifications.unsubscribe.ts",
  ],
  jsonPaths: ["mobile/locales/ar.json"],
  markdownPaths: ["mobile/store/listing.ar.md"],
};

const result = checkArabicDialect({
  sourcePaths: DIALECT_CHECK_TARGETS.sourcePaths.map((p) => resolve(repoRoot, p)),
  jsonPaths: DIALECT_CHECK_TARGETS.jsonPaths.map((p) => resolve(repoRoot, p)),
  markdownPaths: DIALECT_CHECK_TARGETS.markdownPaths.map((p) => resolve(repoRoot, p)),
});

if (!result.ok) {
  console.error(result.message);
  for (const item of result.findings.slice(0, 30)) {
    console.error(`  ${item.file} (${item.where}): ${item.words.join("، ")} — ${item.text.slice(0, 120)}`);
  }
  if (result.findings.length > 30) console.error(`  …and ${result.findings.length - 30} more`);
  process.exit(1);
}
console.log(result.message);
