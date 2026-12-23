#!/usr/bin/env node
/**
 * The repository's Actions logs are public. EAS CLI output can hold certificate serials, iPhone
 * ids, admin emails and people's names, so it is saved to a file and only this version is shown.
 * As a command: `node scripts/redact-log.cjs file` prints the last lines, redacted.
 */
const fs = require("node:fs");

const HIDDEN = "[hidden]";
const SAFE_QUOTED = new Set(["com.famy.app", "production", "preview", "development", "eas.json", "famy"]);

// iPhone ids: 8-16 digits, or 40 on older phones. EAS prints the phone's name on the same line.
const DEVICE_ID = /\b(?:[0-9A-Fa-f]{8}-[0-9A-Fa-f]{16}|[0-9A-Fa-f]{40})\b/;

function redactLine(line) {
  if (DEVICE_ID.test(line)) return HIDDEN;
  const hideQuoted = (all, before, quote, value) =>
    SAFE_QUOTED.has(value) ? all : `${before}${quote}${HIDDEN}${quote}`;
  return (
    line
      .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, HIDDEN)
      .replace(/[^\s<>()"',;:=]+(?:@|%40|\\u0040)[^\s<>()"',;:]+\.[^\s<>()"',;:]+/gi, HIDDEN)
      .replace(/()(")([^"]*)"/g, hideQuoted)
      // Only a quote that opens a word, so "don't" stays.
      .replace(/(^|[\s([{=:,])(')(.+?)'(?=$|[\s)\]},.:;])/g, hideQuoted)
      .replace(/(serial(?:\s*number)?\s*[:=]?\s*)(?!number\b)([0-9A-Za-z]{6,})/gi, `$1${HIDDEN}`)
      // Team and account lines carry the person's legal name on an Individual account.
      .replace(/\b((?:apple |provider |developer )?team(?: name)?\s*[:=]?\s+)[A-Z0-9].*/gi, `$1${HIDDEN}`)
      .replace(/\b[A-Z0-9]{10} \(.*\)/g, HIDDEN)
      .replace(/\b[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}\b/g, HIDDEN)
      .replace(/\b[0-9A-Fa-f]{16,}\b/g, HIDDEN)
  );
}

function redact(text) {
  return (
    String(text)
      // Colour codes would split the values above.
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
      .split("\n")
      .map(redactLine)
      .join("\n")
  );
}

module.exports = { redact };

if (require.main === module) {
  const lines = redact(fs.readFileSync(process.argv[2], "utf8")).trimEnd().split("\n");
  console.log(lines.slice(-15).join("\n"));
}
