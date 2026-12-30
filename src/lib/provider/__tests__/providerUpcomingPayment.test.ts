import { describe, expect, it } from "vitest";
import { providerUpcomingBookingSubtitle } from "../providerUpcomingPayment";

describe("providerUpcomingBookingSubtitle", () => {
  it("shows awaiting payment with Cairo deadline for confirmed unpaid bookings", () => {
    const hint = providerUpcomingBookingSubtitle(
      {
        status: "confirmed",
        start_at: "2026-12-31T12:00:00.000Z",
        status_changed_at: "2026-12-30T10:00:00.000Z",
        payments: [{ status: "pending", payment_method_type: "online" }],
      },
      { hoursAfterConfirm: 2, minutesBeforeStart: 60 },
      "ar",
    );
    expect(hint?.key).toBe("proHome.upcomingAwaitingPaymentBy");
    expect(hint?.params.time).toBeTruthy();
    expect(hint?.params.time).not.toMatch(/[\u0660-\u0669]/);
  });

  it("returns null when payment is captured", () => {
    expect(
      providerUpcomingBookingSubtitle(
        {
          status: "confirmed",
          start_at: "2026-12-31T12:00:00.000Z",
          status_changed_at: "2026-12-30T10:00:00.000Z",
          payments: [{ status: "captured", payment_method_type: "online" }],
        },
        undefined,
        "en",
      ),
    ).toBeNull();
  });
});