import { describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import {
  formatProviderBookingActionErrorMessage,
  translateProviderBookingActionError,
} from "../providerBookingActionErrors";

describe("translateProviderBookingActionError", () => {
  it("maps cancellation and no-show server messages to i18n keys", () => {
    expect(
      translateProviderBookingActionError("A note is required for this cancellation reason."),
    ).toBe("pro.booking.errors.cancellationNoteRequired");
    expect(
      translateProviderBookingActionError(
        "This booking has already progressed and can no longer be cancelled this way. Please use support, no-show, or dispute options instead.",
      ),
    ).toBe("pro.booking.errors.cancellationTooLate");
    expect(
      translateProviderBookingActionError(
        "A no-show can only be reported while the provider is on the way or has arrived.",
      ),
    ).toBe("pro.booking.errors.noShowWrongStatus");
    expect(
      translateProviderBookingActionError("This booking already has an active no-show report."),
    ).toBe("pro.booking.errors.noShowAlreadyActive");
  });
});

describe("formatProviderBookingActionErrorMessage", () => {
  const t = i18n.t.bind(i18n);

  it("never returns raw English when a rule matches", async () => {
    await i18n.changeLanguage("ar");
    expect(
      formatProviderBookingActionErrorMessage(t, {
        message: "A note is required for this cancellation reason.",
      }),
    ).toBe("اكتب سبب الإلغاء، فهذا السبب يحتاج إلى ملاحظة");
    expect(
      formatProviderBookingActionErrorMessage(t, {
        message:
          "BOOKING_ONLINE_NO_TRAVEL_STEPS: Online lessons have no on-the-way or arrival steps.",
      }),
    ).toMatch(/أونلاين/);
  });

  it("falls back to common.somethingWentWrong", async () => {
    await i18n.changeLanguage("ar");
    expect(
      formatProviderBookingActionErrorMessage(t, { message: "Unexpected upstream failure" }),
    ).toBe("حدثت مشكلة، حاول مرة أخرى");
  });
});
