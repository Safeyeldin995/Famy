import { describe, expect, it } from "vitest";
import { shouldShowCategoryServicePicker } from "../categoryServicePicker";

describe("category service picker visibility", () => {
  it("hides one hourly service; keeps one fixed package", () => {
    expect(
      shouldShowCategoryServicePicker([
        { id: "s1", slug: "quran-lessons", pricing_model: "hourly" },
      ]),
    ).toBe(false);
    expect(
      shouldShowCategoryServicePicker([
        {
          id: "s2",
          slug: "elderly-overnight-assistance",
          pricing_model: "fixed",
          duration_min: 720,
        },
      ]),
    ).toBe(true);
  });

  it("shows the list for several services", () => {
    expect(
      shouldShowCategoryServicePicker([
        { id: "a", slug: "hourly-babysitting", pricing_model: "hourly" },
        { id: "b", slug: "full-day-babysitting", pricing_model: "fixed", duration_min: 600 },
      ]),
    ).toBe(true);
  });
});