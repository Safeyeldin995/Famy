#!/usr/bin/env node
/**
 * The repository's Actions logs are public. EAS CLI output can hold certificate serials, iPhone
 * ids, admin emails and people's names, so it is saved to a file and only this version is shown.
 * As a command: `node scripts/redact-log.cjs file` prints the last lines, redacted.
 */
const fs = require("node:fs");

const HIDDEN = "[hidden]";
const SAFE_QUOTED = new Set(["com.famy.app", "production", "preview", "development", "eas.json", "famy"]);

function redact(text) {
  return (
    String(text)
      // Colour codes would split the values below.
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
      .replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+\.[^\s<>()"',;:]+/g, HIDDEN)
      .replace(/"([^"\n]*)"/g, (all, value) => (SAFE_QUOTED.has(value) ? all : `"${HIDDEN}"`))
      .replace(/(serial(?:\s*number)?\s*[:=]?\s*)(?!number\b)([0-9A-Za-z]{6,})/gi, `$1${HIDDEN}`)
      // Team and account lines carry the person's legal name on an Individual account.
      .replace(/\b((?:apple |provider |developer )?team(?: name)?\s*[:=]?\s+)[A-Z0-9][^\n]*/gi, `$1${HIDDEN}`)
      // iPhone ids: 8-16 digits, or 40 on older phones. Then any long hex value.
      .replace(/\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{16}\b/g, HIDDEN)
      .replace(/\b[0-9A-Fa-f]{16,}\b/g, HIDDEN)
  );
}

module.exports = { redact };

if (require.main === module) {
  const lines = redact(fs.readFileSync(process.argv[2], "utf8")).trimEnd().split("\n");
  console.log(lines.slice(-15).join("\n"));
}
