import { describe, expect, it } from "vitest";
import { adminErrorKey } from "../adminErrorText";

describe("adminErrorKey category RPC codes", () => {
  it("maps CATEGORY_* errors to adminErrors keys", () => {
    expect(adminErrorKey(new Error("CATEGORY_NAME_REQUIRED"))).toBe(
      "adminErrors.categoryNameRequired",
    );
    expect(adminErrorKey(new Error("CATEGORY_NAME_TOO_LONG"))).toBe(
      "adminErrors.categoryNameTooLong",
    );
    expect(adminErrorKey(new Error("CATEGORY_SORT_INVALID"))).toBe(
      "adminErrors.categorySortInvalid",
    );
    expect(adminErrorKey(new Error("CATEGORY_NOTHING_TO_CHANGE"))).toBe(
      "adminErrors.categoryNothingToChange",
    );
  });
});
