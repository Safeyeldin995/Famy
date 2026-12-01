/**
 * Whole-month age matching PostgreSQL
 * `EXTRACT(YEAR FROM age(at_date, dob)) * 12 + EXTRACT(MONTH FROM age(at_date, dob))`
 * used by `assert_babysitting_booking_eligible`.
 * `atInstant` is read as the Cairo calendar date of a timestamptz
 * (`(start_at AT TIME ZONE 'Africa/Cairo')::date`), so a 00:30 Cairo start
 * counts the child's age on that Cairo day, on the client and the server.
 */
const CAIRO_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function cairoCalendarDate(isoOrDate: string | Date): { y: number; m: number; d: number } {
  if (typeof isoOrDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    const [y, m, d] = isoOrDate.split("-").map(Number);
    return { y, m, d };
  }
  const at = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const parts: Record<string, number> = {};
  for (const p of CAIRO_DATE.formatToParts(at)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return { y: parts.year, m: parts.month, d: parts.day };
}

export function ageInWholeMonthsAtCairoDate(dateOfBirth: string, atInstant: string | Date): number {
  const dob = cairoCalendarDate(dateOfBirth);
  const at = cairoCalendarDate(atInstant);
  let months = (at.y - dob.y) * 12 + (at.m - dob.m);
  if (at.d < dob.d) months -= 1;
  return months;
}

export const CHILD_AGE_MONTH_MIN = 0;
export const CHILD_AGE_MONTH_MAX = 215;

export function childAgeMonthsInSupportedRange(months: number): boolean {
  return months >= CHILD_AGE_MONTH_MIN && months <= CHILD_AGE_MONTH_MAX;
}
