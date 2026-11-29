import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { validateCategoryEdit } from "../validateCategoryEdit";

const t = ((key: string) => key) as TFunction;

describe("validateCategoryEdit", () => {
  it("requires non-empty trimmed names and valid sort", () => {
    expect(validateCategoryEdit({ name_en: "  ", name_ar: "تنظيف", sort_order: "" }, t)).toEqual({
      name_en: "admin.settings.categoryNameEnRequired",
    });
    expect(
      validateCategoryEdit({ name_en: "x".repeat(81), name_ar: "تنظيف", sort_order: "" }, t),
    ).toHaveProperty("name_en", "admin.settings.categoryNameTooLong");
    expect(validateCategoryEdit({ name_en: "Home", name_ar: "بيت", sort_order: 1001 }, t)).toEqual({
      sort_order: "admin.settings.categorySortInvalid",
    });
    expect(validateCategoryEdit({ name_en: "Home", name_ar: "بيت", sort_order: 5 }, t)).toEqual({});
  });
});
