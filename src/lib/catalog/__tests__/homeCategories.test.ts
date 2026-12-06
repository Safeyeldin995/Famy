import { describe, expect, it } from "vitest";
import {
  homeCategoryDbSlug,
  homeCategoryLessonSlug,
  isHomeCategoryId,
  servicesForHomeCategory,
} from "../homeCategories";

const services = [
  { slug: "school-subject-tutoring" },
  { slug: "homework-support" },
  { slug: "quran-lessons" },
  { slug: "music-lessons" },
];

describe("homeCategories", () => {
  it("keeps Quran and music out of school tutoring and in their own groups", () => {
    expect(servicesForHomeCategory(services, "tutoring").map((s) => s.slug)).toEqual([
      "school-subject-tutoring",
      "homework-support",
    ]);
    expect(servicesForHomeCategory(services, "quran").map((s) => s.slug)).toEqual([
      "quran-lessons",
    ]);
    expect(servicesForHomeCategory(services, "music").map((s) => s.slug)).toEqual([
      "music-lessons",
    ]);
  });

  it("maps groups to their DB category and lesson service", () => {
    expect(homeCategoryDbSlug("quran")).toBe("quran");
    expect(homeCategoryDbSlug("babysitting")).toBe("babysitting");
    expect(homeCategoryLessonSlug("music")).toBe("music-lessons");
    expect(homeCategoryLessonSlug("tutoring")).toBeNull();
    expect(isHomeCategoryId("quran")).toBe(true);
    expect(isHomeCategoryId("cleaning")).toBe(false);
  });
});

describe("home doors", () => {
  it("shows home doors in order, only for live categories", async () => {
    const { visibleHomeDoors } = await import("../homeCategories");
    expect(
      visibleHomeDoors(["babysitting", "music", "tutoring", "quran", "languages", "elderly-care"]),
    ).toEqual(["tutoring", "quran", "music", "languages", "elderly-care", "babysitting"]);
    expect(visibleHomeDoors(["babysitting", "tutoring", "elderly-care"])).toEqual([
      "tutoring",
      "elderly-care",
      "babysitting",
    ]);
    expect(visibleHomeDoors(["cleaning"])).toEqual([]);
  });

  it("maps lesson services to their own categories", async () => {
    const { lessonServiceCategorySlug, homeCategoryDbSlug } = await import("../homeCategories");
    expect(lessonServiceCategorySlug("quran-lessons")).toBe("quran");
    expect(lessonServiceCategorySlug("music-lessons")).toBe("music");
    expect(lessonServiceCategorySlug("math")).toBeNull();
    expect(homeCategoryDbSlug("quran")).toBe("quran");
    expect(homeCategoryDbSlug("music")).toBe("music");
  });

  it("hides school tutoring while its category is off and brings it back when on (launch scope)", async () => {
    const { visibleHomeDoors, isHomeCategoryUnavailable, isSchoolTutoringLive } = await import(
      "../homeCategories"
    );
    const off = ["babysitting", "quran", "music"];
    const on = ["babysitting", "quran", "music", "tutoring"];
    expect(visibleHomeDoors(off)).toEqual(["quran", "music", "babysitting"]);
    expect(visibleHomeDoors(on)).toEqual(["tutoring", "quran", "music", "babysitting"]);
    expect(isHomeCategoryUnavailable("tutoring", off)).toBe(true);
    expect(isHomeCategoryUnavailable("tutoring", on)).toBe(false);
    expect(isHomeCategoryUnavailable("quran", off)).toBe(false);
    // Not loaded yet, or not a customer group: never flash the message.
    expect(isHomeCategoryUnavailable("tutoring", undefined)).toBe(false);
    expect(isHomeCategoryUnavailable("cleaning", off)).toBe(false);
    expect(isSchoolTutoringLive(off)).toBe(false);
    expect(isSchoolTutoringLive(on)).toBe(true);
    expect(isSchoolTutoringLive(undefined)).toBe(false);
  });

  it("landing doors never promise school tutoring before the live list loads", async () => {
    const { landingDoorKeys } = await import("../homeCategories");
    expect(landingDoorKeys(undefined)).toEqual([
      "quran",
      "music",
      "languages",
      "elderly-care",
      "babysitting",
    ]);
    expect(landingDoorKeys(["babysitting", "quran", "music", "languages", "elderly-care"])).toEqual(
      ["quran", "music", "languages", "elderly-care", "babysitting"],
    );
    expect(
      landingDoorKeys(["babysitting", "quran", "music", "tutoring", "languages", "elderly-care"]),
    ).toEqual(["tutoring", "quran", "music", "languages", "elderly-care", "babysitting"]);
  });
});
