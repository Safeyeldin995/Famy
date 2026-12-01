/**
 * Every moment Famy shows (a booking start, a review date, a promo expiry) is shown on
 * Cairo time, whatever time zone the phone or browser is on. Families abroad would
 * otherwise see a lesson at 4:00 م in one list and 6:00 م on its detail screen.
 *
 * Use these instead of calling `toLocaleDateString` / `toLocaleTimeString` on an instant.
 * Calendar-day pickers that build a local `Date` for "today + n" are the one exception:
 * they label device-local days on purpose.
 */
export const CAIRO_TIME_ZONE = "Africa/Cairo";

export function famyDateLocale(language: string): string {
  return language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-EG";
}

type DateOptions = Omit<Intl.DateTimeFormatOptions, "timeZone">;

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

/** Date part of an instant on Cairo time, e.g. «الخميس 4 ديسمبر». */
export function cairoDateLabel(
  value: Date | string | number,
  locale: string,
  options: DateOptions = { weekday: "short", month: "short", day: "numeric" },
): string {
  return toDate(value).toLocaleDateString(locale, { ...options, timeZone: CAIRO_TIME_ZONE });
}

/** Time part of an instant on Cairo time, e.g. «6:00 م». */
export function cairoTimeLabel(
  value: Date | string | number,
  locale: string,
  options: DateOptions = { hour: "numeric", minute: "2-digit" },
): string {
  return toDate(value).toLocaleTimeString(locale, { ...options, timeZone: CAIRO_TIME_ZONE });
}

/** Date and time of an instant on Cairo time, joined the locale's way. */
export function cairoDateTimeLabel(
  value: Date | string | number,
  locale: string,
  options: DateOptions = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
): string {
  return toDate(value).toLocaleString(locale, { ...options, timeZone: CAIRO_TIME_ZONE });
}
