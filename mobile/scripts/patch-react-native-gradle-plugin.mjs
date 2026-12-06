#!/usr/bin/env node
/**
 * EAS/Android CI builds include @react-native/gradle-plugin as a composite build.
 * Its settings.gradle.kts applies org.gradle.toolchains.foojay-resolver-convention
 * from the Gradle Plugin Portal. Portal resolution has failed intermittently on
 * GitHub-hosted runners (see mobile-apk.yml), while JAVA_HOME is already Temurin 17
 * from actions/setup-java — so the Foojay auto-provisioner is not needed in CI.
 *
 * This script is a no-op outside CI. It does not change developer machines.
 */
import fs from "node:fs";
import path from "node:path";

if (process.env.CI !== "true") {
  process.exit(0);
}

const settingsPath = path.join(
  process.cwd(),
  "node_modules",
  "@react-native",
  "gradle-plugin",
  "settings.gradle.kts",
);

if (!fs.existsSync(settingsPath)) {
  console.warn("[patch-rn-gradle] @react-native/gradle-plugin not installed; skipping");
  process.exit(0);
}

const marker = "Patched for CI: skip foojay-resolver-convention";
let text = fs.readFileSync(settingsPath, "utf8");
if (text.includes(marker)) {
  process.exit(0);
}

const foojayLine =
  /^\s*plugins\s*\{\s*id\("org\.gradle\.toolchains\.foojay-resolver-convention"\)\.version\("[^"]+"\)\s*\}\s*$/m;

if (!foojayLine.test(text)) {
  console.warn("[patch-rn-gradle] Foojay plugin line not found; skipping");
  process.exit(0);
}

text = text.replace(
  foojayLine,
  `// ${marker} (Gradle Plugin Portal flake on runners; JAVA_HOME is already JDK 17).`,
);
fs.writeFileSync(settingsPath, text);
console.log("[patch-rn-gradle] Removed foojay-resolver-convention for CI build");