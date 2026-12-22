import { describe, expect, it } from "vitest";
import {
  isCustomerSignedInWebPath,
  isCustomerWebPath,
  ACCOUNT_DELETE_INTENT,
  isRetiredPreviewPath,
  isWebSurfacePathAllowed,
  normalizeWebPathname,
  safeCustomerReturnTo,
} from "../webSurface";

const off = { customerEmailAuthEnabled: false };
const emailAuthOn = { customerEmailAuthEnabled: true };

describe("normalizeWebPathname", () => {
  it("strips trailing slashes", () => {
    expect(normalizeWebPathname("/login/")).toBe("/login");
  });
});

describe("isWebSurfacePathAllowed", () => {
  it("allows the landing and static marketing pages", () => {
    for (const path of ["/", "/about", "/contact", "/help", "/content/privacy", "/terms", "/privacy", "/data-deletion"]) {
      expect(isWebSurfacePathAllowed(path, {}, off)).toBe(true);
    }
  });

  it("allows admin, staff, provider share, and APIs", () => {
    expect(isWebSurfacePathAllowed("/staff", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/admin/settings", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/provider/abc-123", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/api/mobile/otp/send", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/account/delete", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/parent-guardian/flag", { token: "x" }, off)).toBe(true);
  });

  it("allows the online-lesson web tree under /online/*", () => {
    expect(isWebSurfacePathAllowed("/online", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/online/login", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/online/wallet", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/online/provider/requests", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/online/room/booking-1", {}, off)).toBe(true);
  });

  it("allows online lesson paymob return", () => {
    expect(isWebSurfacePathAllowed("/online/lessons/id-1", { paymob_return: "1" }, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/online/lessons/id-1", {}, off)).toBe(true);
  });

  it("allows the unpaid-fees Paymob return page", () => {
    expect(isWebSurfacePathAllowed("/pay/fees-return", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/pay/fees-return/", "?success=true&id=1", off)).toBe(true);
    expect(isWebSurfacePathAllowed("/pay/other", {}, off)).toBe(false);
  });

  it("keeps phone password reset inside /online", () => {
    expect(isWebSurfacePathAllowed("/online/forgot-phone", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/online/otp", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/online/set-password", {}, off)).toBe(true);
    // Providers reset their password through the shared chain, so it is served too.
    expect(isWebSurfacePathAllowed("/auth/forgot", {}, off)).toBe(true);
  });

  it("serves every customer service and the account pages", () => {
    for (const path of [
      "/home",
      "/account",
      "/category/babysitting",
      "/category/elderly-care",
      "/category/music",
      "/category/tutoring",
      "/provider/p1",
      "/book/provider-1",
      "/booking/book-1",
      "/bookings",
      "/profile",
      "/family-members",
      "/family-members/new",
      "/addresses",
      "/addresses/new",
      "/addresses/a1",
      "/notification-preferences",
      "/favorites",
      "/promo-codes",
      "/messages",
      "/messages/c1",
      "/notifications",
    ]) {
      expect(isWebSurfacePathAllowed(path, {}, off), path).toBe(true);
    }
    expect(isWebSurfacePathAllowed("/booking/book-1", { paymob_return: "1" }, off)).toBe(true);
  });

  it("needs a session for account and booking pages, not for browsing", () => {
    expect(isCustomerSignedInWebPath("/home")).toBe(false);
    expect(isCustomerSignedInWebPath("/category/babysitting")).toBe(false);
    expect(isCustomerSignedInWebPath("/book/provider-1")).toBe(true);
    expect(isCustomerSignedInWebPath("/booking/b1")).toBe(true);
    expect(isCustomerSignedInWebPath("/profile/")).toBe(true);
    expect(isCustomerSignedInWebPath("/addresses/new")).toBe(true);
    expect(isCustomerSignedInWebPath("/online/tutors")).toBe(false);
    expect(isCustomerSignedInWebPath("/pro/bookings")).toBe(false);
  });

  it("blocks legacy app routes", () => {
    expect(isWebSurfacePathAllowed("/app", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/category/", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/chat/c1", {}, off)).toBe(false);
    expect(isCustomerWebPath("/bookingsx")).toBe(false);
  });

  it("allows account-deletion auth only with intent", () => {
    const intent = { intent: ACCOUNT_DELETE_INTENT };
    expect(isWebSurfacePathAllowed("/login", intent, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/otp", intent, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/auth/forgot", intent, off)).toBe(true);
  });

  it("sends retired /preview bookmarks to the home page", () => {
    expect(isWebSurfacePathAllowed("/preview/login", {}, off)).toBe(false);
    expect(isRetiredPreviewPath("/preview")).toBe(true);
    expect(isRetiredPreviewPath("/preview/pro/bookings")).toBe(true);
    expect(isRetiredPreviewPath("/previews")).toBe(false);
    expect(isRetiredPreviewPath("/pro")).toBe(false);
  });

  it("allows customer email auth web paths only when the flag is on", () => {
    expect(isWebSurfacePathAllowed("/auth/signup", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/auth/signup", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/auth/email-login", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/auth/phone", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/home", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/home", {}, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/setup", {}, off)).toBe(true);
  });
});

describe("provider sign-up path on the website (login to /pro/apply)", () => {
  it("serves the OTP, set-password and provider application routes without the web email-auth flag", () => {
    for (const p of [
      "/otp",
      "/auth/set-password",
      "/login",
      "/pro",
      "/pro/apply",
      "/pro/setup/x",
      "/pro/bookings",
      "/pro/profile",
      "/pro/notifications",
      "/pro/earnings",
    ]) {
      expect(isWebSurfacePathAllowed(p, {}, emailAuthOn)).toBe(true);
      expect(isWebSurfacePathAllowed(p, {}, off)).toBe(true);
    }
  });

  it("accepts only safe customer pages as the after-login return", () => {
    expect(safeCustomerReturnTo("/book/p1?serviceId=s1")).toBe("/book/p1?serviceId=s1");
    expect(safeCustomerReturnTo("/provider/p1")).toBe("/provider/p1");
    expect(safeCustomerReturnTo("/profile")).toBe("/profile");
    expect(safeCustomerReturnTo("/category/babysitting#top")).toBe("/category/babysitting#top");
    for (const bad of [
      "https://evil.com/book/p1",
      "//evil.com/book/p1",
      "/\\evil.com",
      "/book/p1 x",
      "javascript:alert(1)",
      "/admin",
      "/pro/bookings",
      "/login",
      "/",
      "/provider/p1/extra",
      "/book/../admin",
      "/book/./p1",
      "/profile/..",
      "/book/%2e%2e/admin",
      "/book/%2E%2E%2Fadmin",
      "/book/p1%2fx",
      "/book/p1%5Cx",
      42,
      null,
    ]) {
      expect(safeCustomerReturnTo(bad), String(bad)).toBeNull();
    }
  });
});
