import { describe, expect, it } from "vitest";
// Relative imports: the app's mobile-unit suite runs this same file.
import {
  bookingDayCount,
  bookingDayPage,
  bookingDayPageCount,
  bookingDayPageOf,
  bookingDayWindow,
} from "../bookingDayWindow";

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
