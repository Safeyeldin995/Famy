#!/usr/bin/env node
/**
 * Reads Maestro `hierarchy` output on stdin and prints review-summary-slot-iso text.
 */
const target = "review-summary-slot-iso";
let text = "";

async function readAll() {
  if (process.stdin.isTTY) return "";
  return await new Promise((resolve) => {
    let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buf += chunk;
    });
    process.stdin.on("end", () => resolve(buf));
  });
}

const input = await readAll();
if (!input.trim()) {
  console.error("parse-review-slot-iso: empty hierarchy");
  process.exit(1);
}

const attrRe = new RegExp(`(?:id|accessibilityIdentifier)=["']${target}["'][^>]*text=["']([^"']+)["']`, "i");
const attrRe2 = new RegExp(`text=["']([^"']+)["'][^>]*(?:id|accessibilityIdentifier)=["']${target}["']`, "i");
const jsonRe = new RegExp(`"${target}"[^\\n]*"text"\\s*:\\s*"([^"]+)"`, "i");

const match = input.match(attrRe) || input.match(attrRe2) || input.match(jsonRe);
if (match?.[1]) {
  text = match[1].trim();
} else if (input.includes(target)) {
  const iso = input.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
  if (iso) text = iso[0];
}

if (!text) {
  console.error(`parse-review-slot-iso: could not find ${target} in hierarchy`);
  process.exit(1);
}
console.log(text);