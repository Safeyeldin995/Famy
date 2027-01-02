import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  categoryOnlineDiscoverable,
  parseCategoryDeliverySearch,
  readStoredCategoryDeliveryMode,
  resolveCategoryDeliveryMode,
  writeStoredCategoryDeliveryMode,
} from "../categoryDeliveryMode";

describe("categoryDeliveryMode", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      clear: () => store.clear(),
      removeItem: (key: string) => store.delete(key),
    });
  });

  it("parses URL search modes", () => {
    expect(parseCategoryDeliverySearch("online")).toBe("online");
    expect(parseCategoryDeliverySearch("in_person")).toBe("in_person");
    expect(parseCategoryDeliverySearch("home")).toBeUndefined();
  });

  it("persists the mode per category in session storage", () => {
    writeStoredCategoryDeliveryMode("quran", "online");
    expect(readStoredCategoryDeliveryMode("quran")).toBe("online");
    expect(readStoredCategoryDeliveryMode("languages")).toBeNull();
  });

  it("hides online for babysitting and when the global switch is off", () => {
    const base = {
      onlineSessions: true,
      onlineSwitchKnown: true,
      categoriesLoaded: true,
      signedIn: true,
      categorySlug: "quran",
      categoryOnlineAllowed: true,
    };
    expect(categoryOnlineDiscoverable(base)).toBe(true);
    expect(categoryOnlineDiscoverable({ ...base, categorySlug: "babysitting" })).toBe(false);
    expect(categoryOnlineDiscoverable({ ...base, onlineSessions: false })).toBe(false);
    expect(categoryOnlineDiscoverable({ ...base, onlineSwitchKnown: false })).toBe(false);
    expect(categoryOnlineDiscoverable({ ...base, signedIn: false })).toBe(false);
    expect(
      categoryOnlineDiscoverable({ ...base, categorySlug: "music", categoryOnlineAllowed: false }),
    ).toBe(false);
  });

  it("stays in person until the default address query settles", () => {
    expect(
      resolveCategoryDeliveryMode({
        categorySlug: "languages",
        onlineChoosable: true,
        hasAddress: false,
        addressSettled: false,
        modeTouched: false,
      }),
    ).toBe("in_person");
  });

  it("stays in person when the address query failed", () => {
    expect(
      resolveCategoryDeliveryMode({
        categorySlug: "languages",
        onlineChoosable: true,
        hasAddress: false,
        addressSettled: true,
        addressLoadFailed: true,
        modeTouched: false,
      }),
    ).toBe("in_person");
  });

  it("defaults to online when the customer has no address and has not chosen yet", () => {
    expect(
      resolveCategoryDeliveryMode({
        categorySlug: "languages",
        onlineChoosable: true,
        hasAddress: false,
        addressSettled: true,
        modeTouched: false,
      }),
    ).toBe("online");
    expect(
      resolveCategoryDeliveryMode({
        categorySlug: "languages",
        onlineChoosable: true,
        hasAddress: true,
        addressSettled: true,
        modeTouched: false,
      }),
    ).toBe("in_person");
    expect(
      resolveCategoryDeliveryMode({
        categorySlug: "languages",
        urlMode: "in_person",
        onlineChoosable: true,
        hasAddress: false,
        addressSettled: true,
        modeTouched: false,
      }),
    ).toBe("in_person");
  });
});
