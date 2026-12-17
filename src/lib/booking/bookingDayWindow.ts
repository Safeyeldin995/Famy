/**
 * Which days the booking and reschedule date strips offer (web and app, via @shared).
 *
 * The window runs from today (day 0) through day max_advance_days (now + N days, the
 * boundary day; later times that day are dropped per slot), or 14 days when the
 * setting is not known yet. The strip shows one page of 14 days at a time,
 * so a 60-day window does not load 60 days of slots at once.
 */
import { cairoYmd } from "../online/onlineWebCairoTime";

export const DEFAULT_BOOKING_DAYS = 14;
export const BOOKING_DAYS_PAGE = 14;
/** Upper bound so a bad setting cannot build an endless strip. */
export const MAX_BOOKING_DAYS = 366;

export function bookingDayCount(maxAdvanceDays?: number | null): number {
  if (
    typeof maxAdvanceDays !== "number" ||
    !Number.isFinite(maxAdvanceDays) ||
    maxAdvanceDays <= 0
  ) {
    return DEFAULT_BOOKING_DAYS;
  }
  // Today is day 0 and day N (now + N days) is still bookable before the deadline time:
  // offer N + 1 days and let the per-slot latestAllowed check drop later times.
  return Math.min(MAX_BOOKING_DAYS, Math.floor(maxAdvanceDays) + 1);
}

/**
 * Cairo's today as a picker day: a local Date whose year/month/day are Cairo's calendar
 * date (the format slotClock / cairoWallTime and slotLookupCalendar read). A device
 * already on tomorrow (Tokyo) or still on yesterday (New York) starts on Cairo's today.
 */
export function cairoPickerToday(now: Date = new Date()): Date {
  const [y, m, d] = cairoYmd(now).split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

/** Picker days from Cairo's today, one per day of the window. */
export function bookingDayWindow(maxAdvanceDays?: number | null, now: Date = new Date()): Date[] {
  const today = cairoPickerToday(now);
  return Array.from({ length: bookingDayCount(maxAdvanceDays) }, (_, index) => {
    const day = new Date(today);
    day.setDate(day.getDate() + index);
    day.setHours(0, 0, 0, 0);
    return day;
  });
}

export function bookingDayPageCount(dayCount: number, pageSize = BOOKING_DAYS_PAGE): number {
  return Math.max(1, Math.ceil(dayCount / pageSize));
}

/** The page that holds `selected` (0 when it is not in the window). */
export function bookingDayPageOf(
  days: readonly Date[],
  selected: Date | null | undefined,
  pageSize = BOOKING_DAYS_PAGE,
): number {
  if (!selected) return 0;
  const index = days.findIndex((day) => day.toDateString() === selected.toDateString());
  return index < 0 ? 0 : Math.floor(index / pageSize);
}

/** The days on one page, with their index in the whole window. */
export function bookingDayPage(
  days: readonly Date[],
  page: number,
  pageSize = BOOKING_DAYS_PAGE,
): { day: Date; index: number }[] {
  const last = bookingDayPageCount(days.length, pageSize) - 1;
  const safe = Math.min(Math.max(0, Math.floor(page)), last);
  return days
    .slice(safe * pageSize, safe * pageSize + pageSize)
    .map((day, i) => ({ day, index: safe * pageSize + i }));
}
