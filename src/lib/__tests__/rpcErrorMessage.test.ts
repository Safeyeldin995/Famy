import { describe, expect, it } from "vitest";
import { rescheduleErrorKey, rpcErrorKey, rpcErrorParams } from "../rpcErrorMessage";
import ar from "../i18n/locales/ar";
import en from "../i18n/locales/en";

const get = (o: any, path: string) => path.split(".").reduce((a, k) => a?.[k], o);

describe("rpcErrorKey", () => {
  it("maps known database messages", () => {
    expect(
      rpcErrorKey({
        message: "You already have an open support request in this category for this booking.",
      }),
    ).toBe("common.rpcErrors.openSupportRequest");
    expect(
      rpcErrorKey(
        new Error(
          "This booking has already progressed and can no longer be cancelled this way. Please use support.",
        ),
      ),
    ).toBe("common.rpcErrors.bookingProgressed");
    expect(
      rpcErrorKey({
        message: "A no-show can only be reported while the provider is on the way or has arrived.",
      }),
    ).toBe("common.rpcErrors.noShowWindow");
    expect(rpcErrorKey({ message: "ONLINE_LESSON_MODIFICATION_CLOSED: locked" })).toBe(
      "common.rpcErrors.onlineLessonModificationClosed",
    );
  });

  it("maps provider onboarding errors", () => {
    expect(rpcErrorKey({ message: "Provider application is read-only while under review." })).toBe(
      "common.rpcErrors.underReview",
    );
    expect(rpcErrorKey({ message: "BABYSITTING_EXTRA_CHILD_PRICE_INVALID" })).toBe(
      "common.rpcErrors.extraChildPriceInvalid",
    );
    expect(rpcErrorKey({ message: "ELDER_CARE_TYPE_REQUIRED" })).toBe(
      "common.rpcErrors.elderCareTypeRequired",
    );
    expect(rpcErrorKey({ message: "ELDER_CARE_SKILL_INVALID" })).toBe(
      "common.rpcErrors.elderCareSkillInvalid",
    );
    expect(rpcErrorKey({ message: "Provider authorization required" })).toBe(
      "common.rpcErrors.providerAuthRequired",
    );
  });

  it("falls back to the generic message", () => {
    expect(rpcErrorKey({ message: "boom" })).toBe("common.somethingWentWrong");
    expect(rpcErrorKey(null)).toBe("common.somethingWentWrong");
  });

  it("has ar and en text for every key", () => {
    for (const key of [
      "common.rpcErrors.openSupportRequest",
      "common.rpcErrors.bookingProgressed",
      "common.rpcErrors.noShowWindow",
      "common.rpcErrors.underReview",
      "common.rpcErrors.extraChildPriceInvalid",
      "common.rpcErrors.elderCareTypeRequired",
      "common.rpcErrors.elderCareSkillInvalid",
      "common.rpcErrors.providerAuthRequired",
      "common.rpcErrors.onlineLessonModificationClosed",
    ]) {
      expect(typeof get(en, key)).toBe("string");
      expect(typeof get(ar, key)).toBe("string");
    }
  });
});

describe("rescheduleErrorKey", () => {
  it("maps online lesson modification closed to the reschedule copy", () => {
    expect(rescheduleErrorKey({ message: "ONLINE_LESSON_MODIFICATION_CLOSED: locked" })).toBe(
      "reschedule.errors.modificationClosed",
    );
  });
});

describe("rpcErrorParams", () => {
  it("reads the companion price range from the database message", () => {
    const error = { message: "ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=100 max=200" };
    expect(rpcErrorKey(error)).toBe("common.rpcErrors.elderCareCompanionPriceOutOfRange");
    expect(rpcErrorParams(error)).toEqual({ min: "100", max: "200" });
    expect(rpcErrorParams({ message: "other" })).toEqual({});
    const typeError = { message: "ELDER_CARE_TYPE_PRICE_OUT_OF_RANGE: min=220 max=800" };
    expect(rpcErrorKey(typeError)).toBe("common.rpcErrors.elderCareTypePriceOutOfRange");
    expect(rpcErrorParams(typeError)).toEqual({ min: "220", max: "800" });
  });
});
