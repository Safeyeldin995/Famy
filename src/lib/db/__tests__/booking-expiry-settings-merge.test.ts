import { describe, expect, it } from "vitest";
import { mergeBookingExpirySettings } from "../settings-queries";

const FORM = { pending_ttl_hours: 8, min_hours_before_start: 3, auto_complete_hours: 4 };

describe("mergeBookingExpirySettings", () => {
  it("keeps completion_auto_from and the unpaid deadlines the form does not edit", () => {
    const existing = {
      pending_ttl_hours: 12,
      min_hours_before_start: 2,
      auto_complete_hours: 6,
      completion_auto_from: "2026-11-12T13:00:00Z",
      confirmed_unpaid_hours_after_confirm: 2,
      confirmed_unpaid_minutes_before_start: 60,
    };
    expect(mergeBookingExpirySettings(existing, FORM)).toEqual({
      ...existing,
      ...FORM,
    });
  });

  it("writes only the form keys when nothing is stored yet", () => {
    expect(mergeBookingExpirySettings(null, FORM)).toEqual(FORM);
    expect(mergeBookingExpirySettings("bad", FORM)).toEqual(FORM);
    expect(mergeBookingExpirySettings([1, 2], FORM)).toEqual(FORM);
  });
});
