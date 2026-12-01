import { describe, expect, it } from "vitest";
import { cairoWallTime } from "@shared/pricing/servicePackages";
import {
  bookingSummaryDateTime,
  bookingTimeLabel,
  bookingWhenValues,
} from "@shared/booking/bookingLabels";

describe("booking picker and summary use the same clock (#802)", () => {
  // 3 December 2026, 17:00 in Cairo (UTC+2) = 15:00 UTC.
  const start = new Date("2026-12-03T15:00:00Z");

  it("the slot chip and the summary both show 5:00 PM Cairo", () => {
    expect(bookingTimeLabel(start, "en-GB", true)).toMatch(/^(17:00|5:00\s?pm)$/i);
    expect(bookingSummaryDateTime(start, "en")).toMatch(/Thursday.*3 December.*(17:00|5:00\s?pm)/i);
    expect(bookingSummaryDateTime(start, "ar")).toContain("5:00");
  });

  it("a picked calendar day + 17:00 is 17:00 Cairo whatever the device zone", () => {
    const picked = new Date(2026, 11, 3); // the day chip the parent tapped
    const slot = cairoWallTime(picked, "17:00");
    expect(slot.toISOString()).toBe("2026-12-03T15:00:00.000Z");
    const when = bookingWhenValues(picked, { start: slot, end: new Date(+slot + 3600000) }, "en-GB", true);
    expect(when.start).toMatch(/^(17:00|5:00\s?pm)$/i);
    expect(when.end).toMatch(/^(18:00|6:00\s?pm)$/i);
  });
});
