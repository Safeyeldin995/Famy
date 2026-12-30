import { describe, expect, it } from "vitest";
import { providerBookingDockHasContent } from "../providerBookingDock";

const base = { isOnline: false };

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
    expect(providerBookingDockHasContent({ ...base, status })).toBe(true);
  });

  it.each(statuses)(
    "online %s only shows a footer when the strip has controls or copy",
    (status) => {
      const has = providerBookingDockHasContent({ ...base, status, isOnline: true });
      if (["on_the_way", "arrived", "arrival_confirmed"].includes(status)) {
        expect(has).toBe(false);
        return;
      }
      expect(has).toBe(true);
    },
  );
});
