/** Egyptian Arabic label for «N hours before …» (1 → ساعة, 2 → ساعتين, 3–10 → N ساعات, 11+ → N ساعة). */
export function arabicHoursBeforeLabel(hours: number): string {
  const n = Math.trunc(Number(hours));
  if (!Number.isFinite(n) || n < 0) return "ساعة";
  if (n === 1) return "ساعة";
  if (n === 2) return "ساعتين";
  if (n >= 3 && n <= 10) return `${n} ساعات`;
  return `${n} ساعة`;
}

/** Returns hoursBefore for policy copy; English callers keep using {{hours}} in locale strings. */
export function cancellationHoursParams(hours: number): { hours: number; hoursBefore: string } {
  return { hours, hoursBefore: arabicHoursBeforeLabel(hours) };
}

/** Babysitting duration and package copy: «ساعتين», «3 ساعات», «11 ساعة». */
export function bookingHoursDurationParams(
  hours: number,
  language: string,
): { hours: number; hoursLabel: string } {
  const n = Math.trunc(Number(hours));
  const safe = Number.isFinite(n) && n > 0 ? n : 0;
  if (language.startsWith("ar")) {
    return { hours: safe, hoursLabel: arabicHoursBeforeLabel(safe) };
  }
  const hoursLabel = safe === 1 ? "1 hour" : `${safe} hours`;
  return { hours: safe, hoursLabel };
}
