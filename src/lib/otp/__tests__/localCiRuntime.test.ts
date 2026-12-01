import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalCiLoopbackRuntime } from "../localCiRuntime.server";

describe("isLocalCiLoopbackRuntime", () => {
  it("is true only for FAMY_ENV=local-ci with a loopback Supabase URL", () => {
    expect(isLocalCiLoopbackRuntime({ FAMY_ENV: "local-ci", SUPABASE_URL: "http://127.0.0.1:54321" })).toBe(true);
    expect(isLocalCiLoopbackRuntime({ FAMY_ENV: "local-ci", SUPABASE_URL: "http://localhost:54321/" })).toBe(true);
  });

  it("is false for a hosted project even when FAMY_ENV says local-ci", () => {
    expect(
      isLocalCiLoopbackRuntime({ FAMY_ENV: "local-ci", SUPABASE_URL: "https://mjhkaiabfnzewprcnojp.supabase.co" }),
    ).toBe(false);
    expect(isLocalCiLoopbackRuntime({ FAMY_ENV: "local-ci", SUPABASE_URL: "http://10.0.2.2:54321" })).toBe(false);
    expect(isLocalCiLoopbackRuntime({ FAMY_ENV: "local-ci" })).toBe(false);
  });

  it("is false without FAMY_ENV=local-ci", () => {
    expect(isLocalCiLoopbackRuntime({ SUPABASE_URL: "http://127.0.0.1:54321" })).toBe(false);
    expect(isLocalCiLoopbackRuntime({ FAMY_ENV: "production", SUPABASE_URL: "http://127.0.0.1:54321" })).toBe(false);
  });
});

describe("resolveOtpProviderKind on the loopback CI stack", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("allows mock in a production build served against loopback Supabase", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OTP_PROVIDER", "mock");
    vi.stubEnv("FAMY_ENV", "local-ci");
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    const { resolveOtpProviderKind } = await import("../otpProviderKind.server");
    expect(resolveOtpProviderKind()).toBe("mock");
  });

  it("still refuses mock in production against a hosted project", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OTP_PROVIDER", "mock");
    vi.stubEnv("FAMY_ENV", "local-ci");
    vi.stubEnv("SUPABASE_URL", "https://mjhkaiabfnzewprcnojp.supabase.co");
    const { resolveOtpProviderKind } = await import("../otpProviderKind.server");
    expect(() => resolveOtpProviderKind()).toThrow(/Production requires/);
  });
});
