import { describe, expect, it } from "vitest";
import { webEmailAuthEnabledFromEnv, webEmailAuthLoopbackProdBuild } from "../webEmailAuthFlags";

describe("webEmailAuthEnabledFromEnv", () => {
  it("is off for production builds without a flag or loopback URL", () => {
    expect(
      webEmailAuthEnabledFromEnv({
        PROD: true,
        VITE_SUPABASE_URL: "https://example.supabase.co",
      }),
    ).toBe(false);
  });

  it("honours VITE_EMAIL_AUTH_ENABLED", () => {
    expect(webEmailAuthEnabledFromEnv({ VITE_EMAIL_AUTH_ENABLED: "1" })).toBe(true);
  });

  it("is on for local-ci production builds against loopback Supabase", () => {
    expect(
      webEmailAuthEnabledFromEnv({
        PROD: true,
        VITE_SUPABASE_URL: "http://127.0.0.1:54321",
      }),
    ).toBe(true);
    expect(
      webEmailAuthLoopbackProdBuild({
        PROD: true,
        VITE_SUPABASE_URL: "http://localhost:54321/",
      }),
    ).toBe(true);
  });
});