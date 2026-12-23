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
// LC_LOAD_DYLIB, LC_REEXPORT_DYLIB, LC_LOAD_UPWARD_DYLIB
const REQUIRED_LOADS = new Set([0xc, 0x8000001f, 0x80000023]);

/** Swift libraries that are part of iOS 16.4, Famy's oldest iOS. Any other one must be in the app. */
const SWIFT_IN_IOS = new Set(
  (
    "ARKit AVFoundation Accelerate CallKit CloudKit Contacts Core CoreAudio CoreData CoreFoundation " +
    "CoreGraphics CoreImage CoreLocation CoreMIDI CoreML CoreMedia CryptoTokenKit Darwin " +
    "DataDetection Dispatch Distributed FileProvider Foundation GLKit GameplayKit HealthKit HomeKit " +
    "IdentityLookup Intents MLCompute MapKit MediaPlayer Metal MetalKit ModelIO NaturalLanguage " +
    "NearbyInteraction Network OSLog ObjectiveC PassKit Photos QuartzCore QuickLook RegexBuilder " +
    "SceneKit ShazamKit SoundAnalysis Speech SpriteKit UIKit UniformTypeIdentifiers VideoToolbox " +
    "Vision WatchConnectivity WebKit _Concurrency _StringProcessing os simd"
  )
    .split(" ")
    .map((name) => `libswift${name}.dylib`),
);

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

/** Every framework program and loose .dylib under a Frameworks folder, frameworks inside too. */
function embeddedBinaries(frameworks) {
  if (!fs.existsSync(frameworks)) return [];
  return fs.readdirSync(frameworks).flatMap((name) => {
    const full = path.join(frameworks, name);
    if (name.endsWith(".dylib")) return [full];
    if (!name.endsWith(".framework")) return [];
    return [
      path.join(full, path.basename(name, ".framework")),
      ...embeddedBinaries(path.join(full, "Frameworks")),
    ];
  });
}

/** Where iOS may look for `library` when `binary` loads it; null when it is part of iOS. */
function candidates(app, binary, library) {
  const [root, ...rest] = library.split("/");
  const relative = rest.join("/");
  if (root === "@executable_path") return [path.join(app, relative)];
  if (root === "@loader_path") return [path.join(path.dirname(binary), relative)];
  if (root !== "@rpath" || SWIFT_IN_IOS.has(relative)) return null;
  // The app's Frameworks folder, the file's own, and those of the frameworks around it.
  const folders = [];
  for (let at = path.dirname(binary); at.startsWith(app); at = path.dirname(at)) {
    folders.push(path.join(at, "Frameworks", relative));
  }
  return folders;
}

/** `app` is the unpacked Famy.app folder. Returns what is loaded from the bundle but not there. */
export function missingFrameworks(app) {
  const binaries = [
    path.join(app, path.basename(app, ".app")),
    ...embeddedBinaries(path.join(app, "Frameworks")),
  ];
  const missing = new Set();
  for (const binary of binaries) {
    const libraries = fs.existsSync(binary) ? requiredLibraries(fs.readFileSync(binary)) : null;
    if (!libraries) {
      missing.add(`${path.basename(binary)} (no readable program file)`);
      continue;
    }
    for (const library of libraries) {
      const places = candidates(app, binary, library);
      if (places && !places.some((place) => fs.existsSync(place))) {
        missing.add(`${library.replace(/^@[^/]+\//, "")} (needed by ${path.basename(binary)})`);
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
