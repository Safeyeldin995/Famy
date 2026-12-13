import { describe, expect, it } from "vitest";
import {
  ACCOUNT_DELETE_INTENT,
  isWebSurfacePathAllowed,
  normalizeWebPathname,
} from "../webSurface";

const off = { previewRoutesEnabled: false, customerEmailAuthEnabled: false };
const previewOn = { previewRoutesEnabled: true, customerEmailAuthEnabled: false };
const emailAuthOn = { previewRoutesEnabled: false, customerEmailAuthEnabled: true };

describe("normalizeWebPathname", () => {
  it("strips trailing slashes", () => {
    expect(normalizeWebPathname("/login/")).toBe("/login");
  });
});

describe("isWebSurfacePathAllowed", () => {
  it("allows the landing and static marketing pages", () => {
    for (const path of ["/", "/about", "/contact", "/help", "/content/privacy"]) {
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

  it("allows booking only with paymob_return=1", () => {
    expect(isWebSurfacePathAllowed("/booking/book-1", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/booking/book-1", { paymob_return: "1" }, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/booking/book-1", "?paymob_return=1", off)).toBe(true);
  });

  it("blocks legacy app routes", () => {
    expect(isWebSurfacePathAllowed("/home", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/app", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/book/provider-1", {}, off)).toBe(false);
  });

  it("allows account-deletion auth only with intent", () => {
    const intent = { intent: ACCOUNT_DELETE_INTENT };
    expect(isWebSurfacePathAllowed("/login", intent, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/otp", intent, off)).toBe(true);
    expect(isWebSurfacePathAllowed("/auth/forgot", intent, off)).toBe(true);
  });

  it("allows preview tree only when preview routes are enabled", () => {
    expect(isWebSurfacePathAllowed("/preview/login", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/preview/login", {}, previewOn)).toBe(true);
  });

  it("allows customer email auth web paths only when the flag is on", () => {
    expect(isWebSurfacePathAllowed("/auth/signup", {}, off)).toBe(false);
    expect(isWebSurfacePathAllowed("/auth/signup", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/auth/email-login", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/auth/phone", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/home", {}, emailAuthOn)).toBe(true);
    expect(isWebSurfacePathAllowed("/home", {}, off)).toBe(false);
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
});
