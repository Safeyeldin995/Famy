import { describe, expect, it } from "vitest";
import {
  isProviderAppOnlyPath,
  openInAppUrl,
  providerAppDeepLink,
  appDeepLink,
  safeAppTarget,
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

  it("accepts only customer screens that have no web page", () => {
    expect(safeAppTarget("/progress/s1")).toBe("/progress/s1");
    expect(safeAppTarget("/chat/c1")).toBeNull();
    expect(safeAppTarget("/students")).toBe("/students");
    expect(safeAppTarget("/bookings")).toBeNull();
    expect(safeAppTarget("/booking/b1")).toBeNull();
    expect(safeAppTarget("/category/babysitting")).toBeNull();
    expect(safeAppTarget("/online/tutors")).toBeNull();
    expect(safeAppTarget("//evil.com/booking/b1")).toBeNull();
    expect(appDeepLink("/booking/b1")).toBe("famy://booking/b1");
    expect(appDeepLink("/bookings")).toBe("famy://bookings");
  });

  it("builds the app deep link for a provider booking", () => {
    expect(providerAppDeepLink("/pro/booking/b1")).toBe("famy://pro-booking/b1");
    expect(providerAppDeepLink(null)).toBe("famy://dashboard");
  });

  it("is reachable on the public website", () => {
    expect(isWebSurfacePathAllowed("/open-in-app", "", { previewRoutesEnabled: false })).toBe(true);
    expect(isWebSurfacePathAllowed("/pro/booking/b1", "", { previewRoutesEnabled: false })).toBe(
      true,
    );
  });

  it("sends provider email buttons to the open-in-app page", () => {
    const origin = "https://famy.example";
    // Booking links open the lesson page, which offers the app for at-home bookings (#717).
    expect(emailActionUrl("/pro/booking/b1", origin)).toBe(`${origin}/online/lessons/b1`);
    expect(emailActionUrl("/booking/b1", origin)).toBe(`${origin}/online/lessons/b1`);
    expect(emailActionUrl("/wallet", origin)).toBe(`${origin}/online/wallet`);
    expect(emailActionUrl("/pro/onboarding", origin)).toBe(`${origin}/pro/onboarding`);
    expect(emailActionUrl("/bookings", origin)).toBe(`${origin}/bookings`);
    expect(emailActionUrl("/chat/c1", origin)).toBe(`${origin}/messages/c1`);
    expect(emailActionUrl("/messages/c1", origin)).toBe(`${origin}/messages/c1`);
    expect(emailActionUrl("/progress/s1", origin)).toBe(`${origin}${openInAppUrl("/progress/s1")}`);
  });
});
