import { describe, expect, it } from "vitest";
import { shouldShowCategoryServicePicker } from "../categoryServicePicker";

describe("category service picker visibility", () => {
  it("hides one hourly service; keeps one fixed package", () => {
    expect(
      shouldShowCategoryServicePicker([
        { id: "s1", slug: "quran-lessons", is_fixed_package: false },
      ]),
    ).toBe(false);
    expect(
      shouldShowCategoryServicePicker([
        {
          id: "s2",
          slug: "elderly-overnight-assistance",
          is_fixed_package: true,
          fixed_hours: 12,
        },
      ]),
    ).toBe(true);
  });

  it("shows the list for several services", () => {
    expect(
      shouldShowCategoryServicePicker([
        { id: "a", slug: "hourly-babysitting", is_fixed_package: false },
        { id: "b", slug: "full-day-babysitting", is_fixed_package: true, fixed_hours: 10 },
      ]),
    ).toBe(true);
  });
});