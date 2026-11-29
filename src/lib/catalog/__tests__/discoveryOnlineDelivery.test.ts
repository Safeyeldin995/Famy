import { describe, expect, it } from "vitest";
import { categoryAllowsOnlineDiscovery } from "../discoveryOnlineDelivery";

describe("categoryAllowsOnlineDiscovery", () => {
  it("allows tutoring groups and search-without-category", () => {
    expect(categoryAllowsOnlineDiscovery(undefined)).toBe(true);
    expect(categoryAllowsOnlineDiscovery("tutoring")).toBe(true);
    expect(categoryAllowsOnlineDiscovery("quran")).toBe(true);
    expect(categoryAllowsOnlineDiscovery("music")).toBe(true);
  });

  it("blocks babysitting", () => {
    expect(categoryAllowsOnlineDiscovery("babysitting")).toBe(false);
  });
});
describe("categoryAllowsOnlineDiscovery with the category's online switch (#639)", () => {
  it("hides online when the admin closed online for the category", () => {
    expect(categoryAllowsOnlineDiscovery("music", false)).toBe(false);
    expect(categoryAllowsOnlineDiscovery("quran", false)).toBe(false);
  });

  it("keeps online for open teaching categories", () => {
    expect(categoryAllowsOnlineDiscovery("quran", true)).toBe(true);
    expect(categoryAllowsOnlineDiscovery("languages", true)).toBe(true);
    expect(categoryAllowsOnlineDiscovery("music", null)).toBe(true);
  });

  it("never opens online for babysitting, even if the flag says so", () => {
    expect(categoryAllowsOnlineDiscovery("babysitting", true)).toBe(false);
  });
});
