import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { localAnonKey } from "../ci/local-anon-key.mjs";

const require = createRequire(import.meta.url);
const { resolveApkBackend, withCleartextForEmulator } = require("../../mobile/emulatorBackend.js");

describe("emulator APK backend", () => {
  it("leaves normal builds alone", () => {
    expect(resolveApkBackend({})).toBeNull();
    expect(resolveApkBackend({ FAMY_APK_BACKEND: "production" })).toBeNull();
  });

  it("points ci-local builds at the emulator's view of the runner loopback", () => {
    expect(resolveApkBackend({ FAMY_APK_BACKEND: "ci-local", FAMY_APK_SUPABASE_KEY: "k" })).toEqual({
      supabaseUrl: "http://10.0.2.2:54321",
      supabasePublishableKey: "k",
      webOrigin: "http://10.0.2.2:8099",
    });
  });

  it("points ci-local-ios at the Mac's own loopback, and never in an EAS build", () => {
    const env = { FAMY_APK_BACKEND: "ci-local-ios", FAMY_APK_SUPABASE_KEY: "k" };
    const flag = { EXPO_PUBLIC_FAMY_CI_LOCAL_PUSH_ON_EMULATOR: "1" };
    expect(resolveApkBackend({ ...env, ...flag })).toEqual({
      supabaseUrl: "http://127.0.0.1:54321",
      supabasePublishableKey: "k",
      webOrigin: "http://127.0.0.1:8099",
    });
    expect(() => resolveApkBackend({ ...env, EAS_BUILD: "true" })).toThrow(/never allowed in an EAS/);
  });

  it("refuses unknown backends and a missing key", () => {
    expect(() => resolveApkBackend({ FAMY_APK_BACKEND: "qa" })).toThrow(/Unknown/);
    expect(() => resolveApkBackend({ FAMY_APK_BACKEND: "ci-local" })).toThrow(/FAMY_APK_SUPABASE_KEY/);
  });

  it.each([
    "EXPO_PUBLIC_FAMY_CI_LOCAL_OAUTH_NONCE_LOG",
    "EXPO_PUBLIC_FAMY_CI_LOCAL_PUSH_ON_EMULATOR",
    "EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS",
  ])("allows %s only in ci-local builds", (name) => {
    const flag = { [name]: "1" };
    expect(() => resolveApkBackend(flag)).toThrow(/only allowed with FAMY_APK_BACKEND=ci-local/);
    expect(() => resolveApkBackend({ ...flag, FAMY_APK_BACKEND: "production" })).toThrow(/only allowed/);
    expect(
      resolveApkBackend({ ...flag, FAMY_APK_BACKEND: "ci-local", FAMY_APK_SUPABASE_KEY: "k" }),
    ).toMatchObject({ supabaseUrl: "http://10.0.2.2:54321" });
  });

  it("app.config.js refuses the reload stress in a production build", () => {
    const { FAMY_APK_BACKEND: _backend, ...env } = process.env;
    const config = spawnSync(process.execPath, ["-e", 'require("./mobile/app.config.js")'], {
      encoding: "utf8",
      env: { ...env, EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS: "1" },
    });
    expect(config.status).not.toBe(0);
    expect(config.stderr).toContain("EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS is only allowed");
  });

  it("turns on cleartext only inside expo-build-properties", () => {
    const plugins = withCleartextForEmulator([
      "expo-router",
      ["expo-build-properties", { android: { kotlinVersion: "2.4.0" } }],
    ]);
    expect(plugins[0]).toBe("expo-router");
    expect(plugins[1][1].android).toEqual({ kotlinVersion: "2.4.0", usesCleartextTraffic: true });
  });

  it("derives the Supabase CLI's well-known development anon key", () => {
    expect(localAnonKey()).toBe(
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0",
    );
  });
});
