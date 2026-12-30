#!/usr/bin/env node
/**
 * Resolve or create an iOS Simulator UDID from `simctl list -j` (never parse human `list` lines).
 */
import { execFileSync } from "node:child_process";

/** @param {string} listJson - output of `xcrun simctl list -j` */
export function pickSimulatorDevice(listJson, deviceName) {
  const data = JSON.parse(listJson);
  const types = data.devicetypes ?? [];
  const type = types.find((t) => t.name === deviceName);
  if (!type?.identifier) {
    throw new Error(`no device type "${deviceName}" in simctl JSON`);
  }

  const runtimes = (data.runtimes ?? [])
    .filter((r) => r.isAvailable && String(r.identifier).includes("SimRuntime.iOS"))
    .sort((a, b) =>
      String(b.version ?? "").localeCompare(String(a.version ?? ""), undefined, { numeric: true }),
    );
  const runtime = runtimes[0];
  if (!runtime?.identifier) {
    throw new Error("no available iOS simulator runtime in simctl JSON");
  }

  const devices = data.devices?.[runtime.identifier] ?? [];
  const existing = devices.find((d) => d.isAvailable !== false && d.name === deviceName);
  if (existing?.udid) {
    return {
      udid: existing.udid,
      runtimeId: runtime.identifier,
      typeId: type.identifier,
      created: false,
    };
  }

  return { udid: null, runtimeId: runtime.identifier, typeId: type.identifier, created: true };
}

export function resolveSimulatorUdid(deviceName, listJson) {
  const pick = pickSimulatorDevice(listJson, deviceName);
  if (pick.udid) return pick.udid;
  const created = execFileSync(
    "xcrun",
    ["simctl", "create", `famy-${deviceName.replace(/[^\w]+/g, "-")}`, pick.typeId, pick.runtimeId],
    { encoding: "utf8" },
  ).trim();
  if (!created) throw new Error(`simctl create returned empty UDID for "${deviceName}"`);
  return created;
}

if (process.argv[1] && process.argv[1].endsWith("simulator-pick.mjs")) {
  const deviceName = process.argv[2];
  if (!deviceName) {
    console.error("usage: simulator-pick.mjs <device name>");
    process.exit(1);
  }
  try {
    const listJson = execFileSync("xcrun", ["simctl", "list", "-j"], { encoding: "utf8" });
    console.log(resolveSimulatorUdid(deviceName, listJson));
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}