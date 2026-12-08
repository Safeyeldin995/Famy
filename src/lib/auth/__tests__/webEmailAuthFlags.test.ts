import { describe, expect, it } from "vitest";
import { webEmailAuthEnabledFromEnv } from "../webEmailAuthFlags";

describe("webEmailAuthEnabledFromEnv", () => {
  it("is off without VITE_EMAIL_AUTH_ENABLED", () => {
    expect(webEmailAuthEnabledFromEnv({})).toBe(false);
    expect(webEmailAuthEnabledFromEnv({ VITE_EMAIL_AUTH_ENABLED: "" })).toBe(false);
  });

  it("honours VITE_EMAIL_AUTH_ENABLED", () => {
    expect(webEmailAuthEnabledFromEnv({ VITE_EMAIL_AUTH_ENABLED: "1" })).toBe(true);
    expect(webEmailAuthEnabledFromEnv({ VITE_EMAIL_AUTH_ENABLED: "true" })).toBe(true);
  });
});