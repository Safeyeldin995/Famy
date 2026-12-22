import { describe, expect, it } from "vitest";
import { adminErrorKey, adminErrorText } from "../adminErrorText";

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

describe("adminErrorKey provider service approval", () => {
  it("explains the production elder care approval failure instead of a generic toast", () => {
    // Exact Postgres message logged on production when the admin pressed approve.
    const error = {
      message: "PROVIDER_SERVICE_INELIGIBLE: Elder care requires verified nursing credentials.",
      code: "P0001",
    };
    expect(adminErrorKey(error)).toBe("adminErrors.elderCareNotVerified");
  });

  it("maps the other service guard errors", () => {
    expect(
      adminErrorKey(
        new Error("PROVIDER_SERVICE_INACTIVE: This service is not open for new providers right now."),
      ),
    ).toBe("adminErrors.serviceInactive");
    expect(
      adminErrorKey(
        new Error("This provider has not completed all mandatory requirements for this service."),
      ),
    ).toBe("adminErrors.serviceRequirementsMissing");
    expect(adminErrorKey(new Error("ELDER_CARE_TYPE_PRICE_OUT_OF_RANGE: min=100 max=200"))).toBe(
      "adminErrors.elderCarePriceOutOfRange",
    );
  });

  it("puts the allowed range into the price message", () => {
    const t = ((key: string, opts?: { min?: string; max?: string }) =>
      `${key}:${opts?.min}-${opts?.max}`) as unknown as Parameters<typeof adminErrorText>[0];
    expect(
      adminErrorText(t, new Error("ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=100 max=200"), "x"),
    ).toBe("adminErrors.elderCarePriceOutOfRange:100-200");
  });
});
