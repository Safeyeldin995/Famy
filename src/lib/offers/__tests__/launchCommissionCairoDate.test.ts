import { describe, expect, it } from "vitest";
import { cairoDateOfInstant, cairoStartOfDayIso } from "../launchOffers";

// #701: the launch commission start date is a Cairo calendar day, DST-aware.
describe("launch commission start date (Cairo)", () => {
  it("winter day starts at 22:00 UTC the day before (UTC+2)", () => {
    expect(cairoStartOfDayIso("2026-12-05")).toBe("2026-12-04T22:00:00.000Z");
  });

  it("summer day starts at 21:00 UTC the day before (UTC+3)", () => {
    expect(cairoStartOfDayIso("2027-07-01")).toBe("2027-06-30T21:00:00.000Z");
  });

  it("round-trips: the saved instant shows the same day after reload", () => {
    for (const day of ["2026-12-05", "2027-01-01", "2027-07-01", "2027-10-31", "2027-04-30"]) {
      const iso = cairoStartOfDayIso(day)!;
      expect(cairoDateOfInstant(iso)).toBe(day);
    }
  });

  it("the stored value from before the fix shows the Cairo day, not the UTC day", () => {
    // Saved as 5 Dec Cairo midnight with the old fixed +02:00.
    expect(cairoDateOfInstant("2026-12-04T22:00:00.000Z")).toBe("2026-12-05");
  });

  it("rejects anything that is not YYYY-MM-DD", () => {
    expect(cairoStartOfDayIso("")).toBeNull();
    expect(cairoStartOfDayIso("5/12/2026")).toBeNull();
  });
});
