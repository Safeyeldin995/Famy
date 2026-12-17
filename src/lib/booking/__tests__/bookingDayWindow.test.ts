import { afterEach, describe, expect, it } from "vitest";
// Relative imports: the app's mobile-unit suite runs this same file.
import {
  bookingDayCount,
  bookingDayPage,
  bookingDayPageCount,
  bookingDayPageOf,
  bookingDayWindow,
  cairoPickerToday,
} from "../bookingDayWindow";
import { slotLookupCalendar } from "../../../components/famio/customerDates";
import { slotClock } from "../freeSlots";

const now = new Date(2026, 11, 17, 15, 30);

describe("booking day window (booking and reschedule, web and app)", () => {
  it("runs through day N (the boundary day), 14 days when unknown", () => {
    expect(bookingDayCount(60)).toBe(61);
    expect(bookingDayCount(12)).toBe(13);
    expect(bookingDayCount(1)).toBe(2);
    expect(bookingDayCount(undefined)).toBe(14);
    expect(bookingDayCount(null)).toBe(14);
    expect(bookingDayCount(0)).toBe(14);
    expect(bookingDayCount(Number.NaN)).toBe(14);
    expect(bookingDayCount(10_000)).toBe(366);
  });

  it("reaches now + N days, the boundary day of a 60-day window", () => {
    const days = bookingDayWindow(60, now);
    expect(days).toHaveLength(61);
    expect(days[0]!.toDateString()).toBe(new Date(2026, 11, 17).toDateString());
    // 17 Dec 2026 + 60 days = 15 Feb 2027: still bookable before 15:30 that day.
    expect(days[60]!.toDateString()).toBe(new Date(2027, 1, 15).toDateString());
    const deadline = new Date(+now + 60 * 86400000);
    expect(deadline.toDateString()).toBe(days[60]!.toDateString());
    expect(days.every((d) => d.getHours() === 0 && d.getMinutes() === 0)).toBe(true);
  });

  it("pages 14 days at a time and opens on the page of the picked day", () => {
    const days = bookingDayWindow(60, now);
    expect(bookingDayPageCount(days.length)).toBe(5);
    expect(bookingDayPage(days, 0).map((d) => d.index)).toEqual(Array.from({ length: 14 }, (_, i) => i));
    expect(bookingDayPage(days, 4).map((d) => d.index)).toEqual([56, 57, 58, 59, 60]);
    expect(bookingDayPage(days, 99).map((d) => d.index)).toEqual([56, 57, 58, 59, 60]);
    expect(bookingDayPage(days, -1)[0]!.index).toBe(0);
    expect(bookingDayPageOf(days, new Date(2027, 1, 10))).toBe(3);
    expect(bookingDayPageOf(days, null)).toBe(0);
    expect(bookingDayPageOf(days, new Date(2030, 0, 1))).toBe(0);
    expect(bookingDayPageCount(bookingDayWindow(undefined, now).length)).toBe(1);
  });
});

describe("the strip starts on Cairo's today, whatever the device's date", () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTz;
  });
  const cases = [
    // 18:00Z: Cairo 20:00 on 17 Dec, Tokyo already 03:00 on 18 Dec.
    { tz: "Asia/Tokyo", now: "2026-12-17T18:00:00Z", cairo: "2026-12-17" },
    // 23:30Z: Cairo 01:30 on 18 Dec, New York still 18:30 on 17 Dec.
    { tz: "America/New_York", now: "2026-12-17T23:30:00Z", cairo: "2026-12-18" },
    { tz: "UTC", now: "2026-12-17T23:30:00Z", cairo: "2026-12-18" },
    { tz: "Africa/Cairo", now: "2026-12-17T18:00:00Z", cairo: "2026-12-17" },
  ];
  for (const c of cases) {
    it(`TZ=${c.tz}: day 0 is Cairo's ${c.cairo} and its 21:00 slot is the Cairo instant`, () => {
      process.env.TZ = c.tz;
      const now = new Date(c.now);
      const today = cairoPickerToday(now);
      const days = bookingDayWindow(14, now);
      expect(slotLookupCalendar(today, true).dateStr).toBe(c.cairo);
      expect(slotLookupCalendar(days[0]!, true).dateStr).toBe(c.cairo);
      expect(days[0]!.toDateString()).toBe(today.toDateString());
      // The picker day feeds slotClock: 21:00 on Cairo's today.
      const [y, m, d] = c.cairo.split("-").map(Number);
      const expected = new Date(Date.UTC(y!, m! - 1, d!, 19, 0)).toISOString(); // Cairo UTC+2 in Dec
      expect(slotClock(days[0]!, true)(21, 0).toISOString()).toBe(expected);
      expect(slotLookupCalendar(days[1]!, true).dateStr).not.toBe(c.cairo);
      expect(days).toHaveLength(15);
    });
  }
});

describe("day-page buttons are not mistaken for the booking step button", () => {
  // The app's Maestro flows (mobile/maestro/journeys/24-elder-care-booking.yaml and others)
  // move through booking steps by tapping the first button whose text matches this
  // pattern. A day-page button called «الأيام التالية» matched «التالي», so the flow kept
  // paging the dates instead of reaching the visit details. Users read it the same way.
  const STEP_BUTTON = /(اختر الموعد|أكد موعد|أكد تفاصيل|أكمل|التالي|السابق|متابعة|Continue|Next|Back)/i;

  it("uses labels outside the step vocabulary in Arabic and English", async () => {
    const ar = (await import("../../i18n/locales/ar")).default;
    const en = (await import("../../i18n/locales/en")).default;
    for (const locale of [ar, en]) {
      expect(locale.bookFlow.earlierDays).not.toMatch(STEP_BUTTON);
      expect(locale.bookFlow.laterDays).not.toMatch(STEP_BUTTON);
    }
    expect(ar.bookFlow.laterDays).toBe("أيام أبعد");
    expect(ar.bookFlow.earlierDays).toBe("أيام أقرب");
  });
});
