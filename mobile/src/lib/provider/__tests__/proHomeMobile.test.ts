import { describe, expect, it } from "vitest";
import { proNavKeys, proState, visibilityModel } from "@shared/provider/proHomeModel";
import { proTabNames, proWebPathToNative } from "../proRoutes";
import { parsePrice, priceBoundsFor, serviceStatusWord, toWesternDigits } from "../proServiceView";
import { providerCanUseNativeApp, providerStatusNativePath } from "../gates";
import ar from "@shared/i18n/locales/ar";
import en from "@shared/i18n/locales/en";

describe("provider tabs by state", () => {
  it("shows home and account only before approval", () => {
    for (const s of ["SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES", "REJECTED", "SUSPENDED"]) {
      expect(proTabNames(proNavKeys(s))).toEqual(["dashboard", "pro-profile"]);
      expect(providerCanUseNativeApp(true, s)).toBe(true);
    }
    expect(proTabNames(proNavKeys("APPROVED"))).toEqual(["dashboard", "jobs", "earnings", "pro-profile"]);
    expect(providerStatusNativePath(true, "DRAFT")).toBe("/pro-apply");
    expect(providerCanUseNativeApp(true, "DRAFT")).toBe(false);
    expect(proState("REJECTED")).toBe("rejected");
  });
});

describe("web paths map to native routes", () => {
  it("covers every button the visibility model can emit", () => {
    const rows = [
      { service_id: "a", is_eligible: false, failure_reasons: ["noAvailability"], service_name_ar: "أ", service_name_en: "A" },
      { service_id: "b", is_eligible: false, failure_reasons: ["invalidPrice"], service_name_ar: "ب", service_name_en: "B" },
    ];
    const m = visibilityModel(rows, { zoneCount: 1, lang: "ar" });
    expect(m.groups.length).toBeGreaterThan(0);
    for (const g of m.groups) if (g.button) expect(proWebPathToNative(g.button.to)).toMatch(/^\/(schedule|pro-)/);
    expect(proWebPathToNative("/pro/availability")).toBe("/schedule");
    expect(proWebPathToNative("/pro/profile?page=services")).toBe("/pro-services");
    expect(proWebPathToNative("/pro/documents")).toBe("/pro-documents");
    expect(proWebPathToNative("/pro/setup/subjects")).toBe("/pro-setup/subjects");
    expect(proWebPathToNative("/pro/setup/babysitting")).toBe("/pro-setup/babysitting");
    expect(proWebPathToNative("/pro")).toBe("/dashboard");
    expect(proWebPathToNative("/pro/unknown")).toBe("/dashboard");
  });
});

describe("service rows and price", () => {
  it("status words", () => {
    expect(serviceStatusWord("pending")).toBe("svcReview");
    expect(serviceStatusWord("approved", { is_eligible: true })).toBe("svcVisible");
    expect(serviceStatusWord("approved", { is_eligible: false, failure_reasons: ["zoneUnavailable"] })).toBe("svcNotInArea");
    expect(serviceStatusWord("approved", { is_eligible: false, failure_reasons: ["noAvailability"] })).toBeNull();
  });
  it("normalises digits", () => {
    expect(toWesternDigits("١٥٠")).toBe("150");
    expect(parsePrice("١٥٠")).toBe(150);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("abc")).toBeNull();
  });
  it("companion hourly elder care waits for data then uses the server range", () => {
    const base = { categorySlug: "elderly-care", pricingModel: "hourly", min: 50, max: 500 };
    expect(priceBoundsFor({ ...base, careLoaded: false, companionRange: undefined }).pending).toBe(true);
    expect(priceBoundsFor({ ...base, careType: "companion", careLoaded: true, companionRange: null }).pending).toBe(true);
    expect(priceBoundsFor({ ...base, careType: "companion", careLoaded: true, companionRange: { min: 100, max: 200 } })).toEqual({ min: 100, max: 200, pending: false });
    expect(priceBoundsFor({ ...base, careType: "nurse", careLoaded: true, companionRange: null })).toEqual({ min: 50, max: 500, pending: false });
    expect(priceBoundsFor({ categorySlug: "babysitting", pricingModel: "hourly", careLoaded: false, companionRange: null, min: 1, max: 2 }).pending).toBe(false);
  });
});

describe("new proHome keys exist in ar and en", () => {
  const keys = ["areasRow","livesInRow","yearsRow","photoRow","aboutRow","docsRow","notifRow","languageRow","accountTitle","svcVisible","svcReview","svcNotInArea","svcNeedsChange","svcPaused","priceLabel","sessionPriceLabel","perHour","perSession","noPrice","addService","subjectsRow","rangeLoading","optionalPill","prepareTitle","prepareHours","preparePhoto","preparePhotoBtn","serviceNotFound","hoursRow","vacationRow","servicesRow","appData","canEditNow","priceHint","priceOutOfRange"];
  it.each([["ar", ar], ["en", en]])("%s", (_l, loc) => {
    const h = (loc as unknown as { proHome: Record<string, string> }).proHome;
    for (const k of keys) expect(typeof h[k], k).toBe("string");
  });
});

import { removeRemovedServices } from "../proServiceView";
describe("removed services", () => {
  it("are filtered out", () => {
    expect(removeRemovedServices([{ status: "removed" }, { status: "approved" }])).toEqual([{ status: "approved" }]);
  });
});
