import { describe, expect, it } from "vitest";
import { adminBookingDayRange } from "../adminDayRange";

describe("adminBookingDayRange", () => {
  it("covers one Cairo day for today in winter (UTC+2)", () => {
    const r = adminBookingDayRange("today", new Date("2026-12-01T09:00:00Z"));
    expect(r).toEqual({ from: "2026-11-30T22:00:00.000Z", to: "2026-12-01T22:00:00.000Z" });
  });

  it("uses the Cairo day after 22:00 UTC", () => {
    const r = adminBookingDayRange("today", new Date("2026-12-01T22:30:00Z"));
    expect(r.from).toBe("2026-12-01T22:00:00.000Z");
  });

  it("covers tomorrow and the next seven days", () => {
    const now = new Date("2026-12-01T09:00:00Z");
    expect(adminBookingDayRange("tomorrow", now)).toEqual({
      from: "2026-12-01T22:00:00.000Z",
      to: "2026-12-02T22:00:00.000Z",
    });
    expect(adminBookingDayRange("week", now).to).toBe("2026-12-07T22:00:00.000Z");
  });

  it("follows summer time (UTC+3)", () => {
    const r = adminBookingDayRange("today", new Date("2026-07-15T09:00:00Z"));
    expect(r.from).toBe("2026-07-14T21:00:00.000Z");
  });
});
