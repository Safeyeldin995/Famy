import { describe, expect, it } from "vitest";
import { onlineWebNotificationHref } from "../onlineWebNotificationLink";

describe("onlineWebNotificationHref", () => {
  it("keeps same-site paths", () => {
    expect(onlineWebNotificationHref("/online/lessons/abc")).toBe("/online/lessons/abc");
  });
  it("opens booking links on the lesson page, which offers the app for at-home bookings (#717)", () => {
    expect(onlineWebNotificationHref("/booking/abc#review")).toBe("/online/lessons/abc");
    expect(onlineWebNotificationHref("/booking/abc?review=1")).toBe("/online/lessons/abc");
    expect(onlineWebNotificationHref("/pro/booking/abc")).toBe("/online/lessons/abc");
  });
  it("opens the wallet on /online/wallet (#717)", () => {
    expect(onlineWebNotificationHref("/wallet")).toBe("/online/wallet");
  });
  it("sends other app-only screens to the open-in-app page (#717)", () => {
    // The provider area is served on the website, so its links open there.
    expect(onlineWebNotificationHref("/pro/onboarding")).toBe("/pro/onboarding");
    expect(onlineWebNotificationHref("/pro/profile#price-1")).toBe("/pro/profile");
    // Customer services and bookings are served on the website too.
    expect(onlineWebNotificationHref("/bookings")).toBe("/bookings");
    expect(onlineWebNotificationHref("/category/music")).toBe("/category/music");
    expect(onlineWebNotificationHref("/chat/c1")).toBe("/messages/c1");
    expect(onlineWebNotificationHref("/progress/s1")).toBe("/open-in-app?to=%2Fprogress%2Fs1");
    expect(onlineWebNotificationHref("/admin/notifications")).toBe("/admin/notifications");
  });
  it("opens a linked student's progress under /online", () => {
    expect(onlineWebNotificationHref("/account/students/abc")).toBe("/online/students/abc");
    expect(onlineWebNotificationHref("/account/students?confirm=self")).toBe(
      "/online/students?confirm=self",
    );
  });
  it("refuses links that could leave the site", () => {
    expect(onlineWebNotificationHref("https://evil.example")).toBeNull();
    expect(onlineWebNotificationHref("//evil.example")).toBeNull();
    expect(onlineWebNotificationHref("/\\evil.example")).toBeNull();
    expect(onlineWebNotificationHref(null)).toBeNull();
  });
});
