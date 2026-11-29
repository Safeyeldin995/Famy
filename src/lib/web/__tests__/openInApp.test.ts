import { describe, expect, it } from "vitest";
import {
  isProviderAppOnlyPath,
  openInAppUrl,
  providerAppDeepLink,
  safeProviderTarget,
} from "../openInApp";
import { isWebSurfacePathAllowed } from "../webSurface";
import { emailActionUrl } from "@/lib/email/notificationEmailTemplate";

describe("provider links open the app (#594)", () => {
  it("only treats the provider area as app-only", () => {
    expect(isProviderAppOnlyPath("/pro")).toBe(true);
    expect(isProviderAppOnlyPath("/pro/booking/b1")).toBe(true);
    expect(isProviderAppOnlyPath("/provider/p1")).toBe(false);
    expect(isProviderAppOnlyPath("/profile")).toBe(false);
  });

  it("accepts only same-site provider targets", () => {
    expect(safeProviderTarget("/pro/booking/b1")).toBe("/pro/booking/b1");
    expect(safeProviderTarget("/pro/booking/b1?review=1")).toBe("/pro/booking/b1?review=1");
    expect(safeProviderTarget("//evil.com/pro")).toBeNull();
    expect(safeProviderTarget("https://evil.com/pro/x")).toBeNull();
    expect(safeProviderTarget("/online/tutors")).toBeNull();
    expect(safeProviderTarget('/pro/"x')).toBeNull();
    expect(safeProviderTarget(42)).toBeNull();
  });

  it("builds the app deep link for a provider booking", () => {
    expect(providerAppDeepLink("/pro/booking/b1")).toBe("famy://pro-booking/b1");
    expect(providerAppDeepLink(null)).toBe("famy://dashboard");
  });

  it("is reachable on the public website", () => {
    expect(isWebSurfacePathAllowed("/open-in-app", "", { previewRoutesEnabled: false })).toBe(true);
    expect(isWebSurfacePathAllowed("/pro/booking/b1", "", { previewRoutesEnabled: false })).toBe(
      false,
    );
  });

  it("sends provider email buttons to the open-in-app page", () => {
    const origin = "https://famy.example";
    expect(emailActionUrl("/pro/booking/b1", origin)).toBe(
      `${origin}${openInAppUrl("/pro/booking/b1")}`,
    );
    expect(emailActionUrl("/booking/b1", origin)).toBe(`${origin}/booking/b1`);
  });
});
