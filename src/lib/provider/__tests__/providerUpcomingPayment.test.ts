import { describe, expect, it } from "vitest";
import { providerUpcomingBookingSubtitle } from "../providerUpcomingPayment";

const settings = { hoursAfterConfirm: 2, minutesBeforeStart: 60 };

describe("providerUpcomingBookingSubtitle", () => {
  it("shows awaiting payment with Cairo deadline for confirmed unpaid online bookings", () => {
    const hint = providerUpcomingBookingSubtitle(
      {
        status: "confirmed",
        service_mode: "online",
        start_at: "2026-12-31T12:00:00.000Z",
        status_changed_at: "2026-12-30T10:00:00.000Z",
      },
      { status: "pending", payment_method_type: "online" },
      settings,
      "ar",
      { paymentsLoaded: true },
    );
    expect(hint?.key).toBe("proHome.upcomingAwaitingPaymentBy");
    expect(hint?.params.time).toBeTruthy();
    expect(hint?.params.time).not.toMatch(/[\u0660-\u0669]/);
  });

  it("returns null when provider_payments_loaded is missing", () => {
    expect(
      providerUpcomingBookingSubtitle(
        {
          status: "confirmed",
          service_mode: "online",
          start_at: "2026-12-31T12:00:00.000Z",
          status_changed_at: "2026-12-30T10:00:00.000Z",
        },
        { status: "pending", payment_method_type: "online" },
        settings,
        "en",
        { paymentsLoaded: undefined as unknown as boolean },
      ),
    ).toBeNull();
  });

  it("returns null when payments are not loaded", () => {
    expect(
      providerUpcomingBookingSubtitle(
        {
          status: "confirmed",
          service_mode: "online",
          start_at: "2026-12-31T12:00:00.000Z",
          status_changed_at: "2026-12-30T10:00:00.000Z",
        },
        null,
        settings,
        "en",
        { paymentsLoaded: false },
      ),
    ).toBeNull();
  });

  it("returns null when payment is captured", () => {
    expect(
      providerUpcomingBookingSubtitle(
        {
          status: "confirmed",
          service_mode: "online",
          start_at: "2026-12-31T12:00:00.000Z",
          status_changed_at: "2026-12-30T10:00:00.000Z",
        },
        { status: "captured", payment_method_type: "online" },
        settings,
        "en",
        { paymentsLoaded: true },
      ),
    ).toBeNull();
  });

  it("returns null for in-person cash bookings", () => {
    expect(
      providerUpcomingBookingSubtitle(
        {
          status: "confirmed",
          service_mode: "in_person",
          start_at: "2026-12-31T12:00:00.000Z",
          status_changed_at: "2026-12-30T10:00:00.000Z",
        },
        { status: "pending", payment_method_type: "cash_on_delivery" },
        settings,
        "ar",
        { paymentsLoaded: true },
      ),
    ).toBeNull();
  });
});