import { afterEach, describe, expect, it } from "vitest";
import { cairoWallTime } from "@/lib/pricing/servicePackages";

// The booking picker hands a local-midnight Date for the chosen day; slot times are
// Cairo wall times. The saved instant must not depend on the device timezone.
const originalTz = process.env.TZ;

function slotInstant(tz: string, time: string): string {
  process.env.TZ = tz;
  const pickedDay = new Date(2026, 11, 20); // 20 December 2026, local midnight in `tz`
  return cairoWallTime(pickedDay, time).toISOString();
}

describe("cairoWallTime is independent of the device timezone", () => {
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it("12:00 Cairo is the same instant with TZ=UTC and TZ=Africa/Cairo", () => {
    const utc = slotInstant("UTC", "12:00");
    const cairo = slotInstant("Africa/Cairo", "12:00");
    expect(utc).toBe("2026-12-20T10:00:00.000Z");
    expect(cairo).toBe(utc);
  });

  it("evening slots match across timezones too", () => {
    expect(slotInstant("UTC", "21:30")).toBe(slotInstant("Africa/Cairo", "21:30"));
    expect(slotInstant("America/New_York", "21:30")).toBe("2026-12-20T19:30:00.000Z");
  });
});
