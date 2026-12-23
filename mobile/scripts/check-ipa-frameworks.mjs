#!/usr/bin/env node
/**
 * Before an iPhone build goes to TestFlight: every framework the app loads at launch must be inside
 * it. A missing one is a crash on open that neither the build nor the upload reports; SDK 58 with
 * dynamic frameworks has one such report, ReactNativeDependencies.framework (expo/expo#53204).
 * Reads the load commands of the app and of each embedded framework, so it needs no Mac.
 * Usage: node scripts/check-ipa-frameworks.mjs Famy.ipa
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MH_MAGIC_64 = 0xfeedfacf;
const FAT_MAGIC = 0xcafebabe;
// Weak loads (0x80000018) may be missing, so they are not listed.
const REQUIRED_LOADS = new Set([0xc, 0x8000001f]); // LC_LOAD_DYLIB, LC_REEXPORT_DYLIB

/** Libraries a 64-bit Mach-O file must find at launch; null when it is not one. */
export function requiredLibraries(buffer) {
  if (buffer.length < 32) return null;
  if (buffer.readUInt32BE(0) === FAT_MAGIC) {
    const offset = buffer.readUInt32BE(16);
    return requiredLibraries(buffer.subarray(offset));
  }
  if (buffer.readUInt32LE(0) !== MH_MAGIC_64) return null;
  const libraries = [];
  let at = 32;
  for (let left = buffer.readUInt32LE(16); left > 0; left -= 1) {
    const size = buffer.readUInt32LE(at + 4);
    if (REQUIRED_LOADS.has(buffer.readUInt32LE(at))) {
      const name = buffer.subarray(at + buffer.readUInt32LE(at + 8), at + size);
      libraries.push(name.subarray(0, name.indexOf(0) < 0 ? name.length : name.indexOf(0)).toString());
    }
    at += size;
  }
  return libraries;
}

/** `app` is the unpacked Famy.app folder. Returns what is loaded from the bundle but not there. */
export function missingFrameworks(app) {
  const frameworks = path.join(app, "Frameworks");
  const entries = fs.existsSync(frameworks) ? fs.readdirSync(frameworks) : [];
  const binaries = [
    path.join(app, path.basename(app, ".app")),
    ...entries
      .filter((name) => name.endsWith(".framework"))
      .map((name) => path.join(frameworks, name, path.basename(name, ".framework"))),
  ];
  const missing = new Set();
  for (const binary of binaries) {
    const libraries = fs.existsSync(binary) ? requiredLibraries(fs.readFileSync(binary)) : null;
    if (!libraries) {
      missing.add(`${path.basename(binary)} (no readable program file)`);
      continue;
    }
    for (const library of libraries) {
      const inBundle = library.match(/^@(?:rpath|executable_path\/Frameworks|loader_path\/Frameworks)\/(.+)$/);
      // iOS itself provides the Swift runtime.
      if (!inBundle || /^libswift/.test(inBundle[1])) continue;
      if (!fs.existsSync(path.join(frameworks, inBundle[1]))) {
        missing.add(`${inBundle[1]} (needed by ${path.basename(binary)})`);
      }
    }
  }
  return { checked: binaries.length, missing: [...missing] };
}

function main(ipa) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipa-"));
  try {
    execFileSync("unzip", ["-q", ipa, "-d", dir]);
    const payload = path.join(dir, "Payload");
    const app = fs.readdirSync(payload).find((name) => name.endsWith(".app"));
    if (!app) throw new Error("The file has no app inside.");
    const { checked, missing } = missingFrameworks(path.join(payload, app));
    if (missing.length > 0) {
      console.log(`::error::The app would crash when opened. Missing inside it: ${missing.join(", ")}. Not sent to TestFlight; see "If the framework check stops the submit" in docs/launch/ios-steps.md.`);
      return 1;
    }
    console.log(`Framework check passed: ${checked} program files, nothing missing.`);
    return 0;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv[2]));
}
