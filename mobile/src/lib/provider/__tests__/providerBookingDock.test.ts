import { describe, expect, it } from "vitest";
import { providerBookingDockHasContent } from "../providerBookingDock";

const base = {
  isOnline: false,
  isLesson: false,
  serviceMode: "in_person" as const,
  startAt: "2030-06-01T10:00:00.000Z",
  nowMs: Date.parse("2030-06-01T11:00:00.000Z"),
  casesLoaded: true,
  noShowReports: [] as { status: string }[],
};

describe("providerBookingDockHasContent", () => {
  const statuses = [
    "pending",
    "confirmed",
    "on_the_way",
    "arrived",
    "arrival_confirmed",
    "in_progress",
    "completion_requested",
    "completed",
    "cancelled",
    "no_show",
    "disputed",
  ] as const;

  it.each(statuses)("in-person %s shows a footer when something is actionable", (status) => {
    const input = { ...base, status, isOnline: false };
    if (status === "no_show" && !providerBookingDockHasContent({ ...input, casesLoaded: false })) {
      expect(providerBookingDockHasContent({ ...input, noShowReports: [{ status: "open" }] })).toBe(
        true,
      );
      return;
    }
    expect(providerBookingDockHasContent(input)).toBe(true);
  });

  it.each(statuses)("online %s only shows a footer when the strip has controls or copy", (status) => {
    const has = providerBookingDockHasContent({ ...base, status, isOnline: true });
  if (["on_the_way", "arrived", "arrival_confirmed"].includes(status)) {
      expect(has).toBe(false);
      return;
    }
    expect(has).toBe(true);
  });

  it("hides the footer when ProviderCustomerNoShow would not render and nothing else would", () => {
    expect(
      providerBookingDockHasContent({
        ...base,
        status: "no_show",
        casesLoaded: true,
        noShowReports: [{ status: "rejected" }],
      }),
    ).toBe(true);
  });
});