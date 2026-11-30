import { describe, expect, it } from "vitest";
import {
  isOnlineReadyProviderService,
  isOfferingModeOptionDisabled,
  isOfferingModeSaveAllowed,
  normalizeOfferingMode,
  offeringModeAllowsInPerson,
  offeringModeAllowsOnline,
} from "../offeringMode";

describe("offeringMode", () => {
  it("defaults unknown values to in_person", () => {
    expect(normalizeOfferingMode("nope")).toBe("in_person");
    expect(normalizeOfferingMode(null)).toBe("in_person");
  });

  it("keeps in-person selectable when online is gated", () => {
    expect(isOfferingModeOptionDisabled("in_person", false)).toBe(false);
    expect(isOfferingModeOptionDisabled("online", false)).toBe(true);
    expect(isOfferingModeOptionDisabled("both", false)).toBe(true);
    expect(isOfferingModeOptionDisabled("online", true)).toBe(false);
    expect(isOfferingModeSaveAllowed("in_person", false)).toBe(true);
    expect(isOfferingModeSaveAllowed("both", false)).toBe(false);
    expect(isOfferingModeSaveAllowed("both", true)).toBe(true);
  });

  it("detects online and in-person availability", () => {
    expect(offeringModeAllowsOnline("both")).toBe(true);
    expect(offeringModeAllowsOnline("online")).toBe(true);
    expect(offeringModeAllowsOnline("in_person")).toBe(false);
    expect(offeringModeAllowsInPerson("both")).toBe(true);
    expect(offeringModeAllowsInPerson("in_person")).toBe(true);
    expect(offeringModeAllowsInPerson("online")).toBe(false);
  });
});

describe("isOnlineReadyProviderService (#685)", () => {
  const quran = {
    status: "approved",
    service: {
      is_active: true,
      online_allowed: true,
      category: { is_active: true, online_allowed: true },
    },
  };
  it("accepts an approved service open for online lessons", () => {
    expect(isOnlineReadyProviderService(quran)).toBe(true);
  });
  it("refuses music (section is at home only)", () => {
    expect(
      isOnlineReadyProviderService({
        ...quran,
        service: { ...quran.service, category: { is_active: true, online_allowed: false } },
      }),
    ).toBe(false);
  });
  it("refuses a switched-off section or service", () => {
    expect(
      isOnlineReadyProviderService({
        ...quran,
        service: { ...quran.service, category: { is_active: false, online_allowed: true } },
      }),
    ).toBe(false);
    expect(
      isOnlineReadyProviderService({ ...quran, service: { ...quran.service, is_active: false } }),
    ).toBe(false);
  });
  it("refuses pending rows and rows without a service", () => {
    expect(isOnlineReadyProviderService({ ...quran, status: "pending" })).toBe(false);
    expect(isOnlineReadyProviderService({ status: "approved", service: null })).toBe(false);
  });
});
