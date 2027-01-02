import { describe, expect, it } from "vitest";
import {
  ADDRESS_PIN_OUTSIDE_CHOSEN_AREA,
  addressDeleteErrorKey,
  addressSaveErrorKey,
  addressSaveErrorMessage,
} from "../addressErrors";
import ar from "../i18n/locales/ar";
import en from "../i18n/locales/en";

describe("addressDeleteErrorKey", () => {
  it("maps the open-booking guard to its own message", () => {
    const error = {
      code: "23503",
      message:
        "ADDRESS_IN_USE_BY_OPEN_BOOKING: This address is used by a booking that has not finished yet.",
    };
    expect(addressDeleteErrorKey(error)).toBe("addresses.inUseByOpenBooking");
  });

  it("maps pin/area mismatch on save", () => {
    expect(
      addressSaveErrorKey({
        message: `${ADDRESS_PIN_OUTSIDE_CHOSEN_AREA}: The map pin is outside the chosen service area.`,
      }),
    ).toBe("addresses.pinOutsideChosenArea");
  });

  it("includes the area label in save failure copy", () => {
    const t = (key: string, opts?: { area?: string }) =>
      key === "addresses.pinOutsideChosenArea" ? `خطأ في ${opts?.area}` : key;
    expect(
      addressSaveErrorMessage(
        t,
        { message: `${ADDRESS_PIN_OUTSIDE_CHOSEN_AREA}: mismatch` },
        "الشيخ زايد",
      ),
    ).toBe("خطأ في الشيخ زايد");
  });

  it("falls back to the generic message for anything else", () => {
    expect(addressDeleteErrorKey({ message: "network down" })).toBe("common.somethingWentWrong");
    expect(addressDeleteErrorKey(null)).toBe("common.somethingWentWrong");
  });

  it("has the copy in both languages", () => {
    expect(ar.addresses.inUseByOpenBooking).toBe(
      "لا يمكن حذف هذا العنوان لأنه مرتبط بحجز لم ينته بعد",
    );
    expect(en.addresses.inUseByOpenBooking).toBe(
      "This address can't be deleted because it's linked to a booking that hasn't finished yet.",
    );
  });
});
