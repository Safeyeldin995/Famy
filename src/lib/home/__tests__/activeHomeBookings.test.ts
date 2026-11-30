import { describe, expect, it } from "vitest";
import {
  CUSTOMER_HOME_ACTIVE_STATUSES,
  customerHomeActiveBookingCtaKey,
  customerHomeActiveBookingNeedsAction,
  customerHomeActiveBookings,
  homeActiveBookingStatusKey,
  pickSoonestCustomerHomeActiveBooking,
  pickSoonestProviderHomeActiveBooking,
  providerHomeActiveBookingCtaKey,
  providerHomeActiveBookingNextStepKey,
  providerHomeActiveBookingNeedsAction,
  providerHomeActiveBookingTargetStatus,
  PROVIDER_HOME_ACTIVE_STATUSES,
  providerHomeActiveBookingStatusKey,
} from "../activeHomeBookings";

describe("activeHomeBookings", () => {
  it("maps every active home status to a customerHome status line key", () => {
    for (const status of CUSTOMER_HOME_ACTIVE_STATUSES) {
      expect(homeActiveBookingStatusKey(status)).toBe(`customerHome.activeStatus.${status}`);
    }
    expect(homeActiveBookingStatusKey("completed")).toBeNull();
    expect(homeActiveBookingStatusKey("disputed")).toBeNull();
  });

  it("picks the soonest active booking by start time", () => {
    const bookings = [
      { id: "b", status: "confirmed", start_at: "2026-06-02T10:00:00Z" },
      { id: "a", status: "on_the_way", start_at: "2026-06-01T10:00:00Z" },
      { id: "c", status: "completed", start_at: "2026-06-01T08:00:00Z" },
    ];
    expect(customerHomeActiveBookings(bookings).map((b) => b.id)).toEqual(["a", "b"]);
    expect(pickSoonestCustomerHomeActiveBooking(bookings)?.id).toBe("a");
  });

  it("maps provider home statuses and provider CTAs", () => {
    for (const status of PROVIDER_HOME_ACTIVE_STATUSES) {
      expect(providerHomeActiveBookingStatusKey(status)).toBe(`providerHome.activeStatus.${status}`);
    }
    expect(pickSoonestProviderHomeActiveBooking([
      { id: "b", status: "confirmed", start_at: "2026-06-02T10:00:00Z" },
      { id: "a", status: "on_the_way", start_at: "2026-06-01T10:00:00Z" },
    ])?.id).toBe("a");
    expect(providerHomeActiveBookingNeedsAction("arrived")).toBe(true);
    expect(providerHomeActiveBookingNextStepKey("arrived")).toBe("providerHome.nextStep.arrived");
    expect(providerHomeActiveBookingCtaKey("confirmed")).toBe("providerHome.cta.onTheWay");
    expect(providerHomeActiveBookingTargetStatus("in_progress")).toBe("completion_requested");
  });

  it("never offers travel or arrival steps for online lessons (#679)", () => {
    for (const status of PROVIDER_HOME_ACTIVE_STATUSES) {
      expect(providerHomeActiveBookingCtaKey(status, "online")).toBeNull();
      expect(providerHomeActiveBookingTargetStatus(status, "online")).toBeNull();
    }
    expect(providerHomeActiveBookingCtaKey("confirmed", "in_person")).toBe(
      "providerHome.cta.onTheWay",
    );
    expect(providerHomeActiveBookingTargetStatus("confirmed", "in_person")).toBe("on_the_way");
    expect(providerHomeActiveBookingTargetStatus("on_the_way", null)).toBe("arrived");
  });

  it("flags arrived and completion_requested for customer action CTAs", () => {
    expect(customerHomeActiveBookingNeedsAction("arrived")).toBe(true);
    expect(customerHomeActiveBookingNeedsAction("completion_requested")).toBe(true);
    expect(customerHomeActiveBookingNeedsAction("confirmed")).toBe(false);
    expect(customerHomeActiveBookingCtaKey("arrived")).toBe("bookingDetail.confirmArrival");
    expect(customerHomeActiveBookingCtaKey("completion_requested")).toBe(
      "bookingDetail.confirmCompletion",
    );
    expect(customerHomeActiveBookingCtaKey("pending")).toBe("customerHome.openBooking");
  });
});
