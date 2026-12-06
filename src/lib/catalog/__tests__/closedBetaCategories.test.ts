import { describe, expect, it } from "vitest";
import {
  CLOSED_BETA_CATEGORY_SLUGS,
  isClosedBetaCategoryRow,
  isClosedBetaCategorySlug,
} from "@/lib/catalog/closedBetaCategories";

describe("closedBetaCategories", () => {
  it("admits closed-beta customer categories", () => {
    expect([...CLOSED_BETA_CATEGORY_SLUGS]).toEqual([
      "babysitting",
      "tutoring",
      "quran",
      "music",
      "languages",
      "elderly-care",
    ]);
    expect(isClosedBetaCategorySlug("languages")).toBe(true);
    expect(isClosedBetaCategorySlug("quran")).toBe(true);
    expect(isClosedBetaCategorySlug("music")).toBe(true);
    expect(isClosedBetaCategorySlug("babysitting")).toBe(true);
    expect(isClosedBetaCategorySlug("tutoring")).toBe(true);
    expect(isClosedBetaCategorySlug("elderly-care")).toBe(true);
  });

  it("excludes home-cleaning and other catalog slugs", () => {
    for (const slug of ["home-cleaning", "cooking", "pet-care", null, ""]) {
      expect(isClosedBetaCategorySlug(slug)).toBe(false);
    }
  });

  it("filters category rows", () => {
    expect(isClosedBetaCategoryRow({ slug: "tutoring" })).toBe(true);
    expect(isClosedBetaCategoryRow({ slug: "home-cleaning" })).toBe(false);
  });
});
