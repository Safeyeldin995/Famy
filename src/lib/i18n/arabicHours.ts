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

/**
 * Duration copy: «ساعتين», «3 ساعات», «11 ساعة», «4.5 ساعة». Arabic strings read {{hoursLabel}};
 * English strings keep reading {{hours}}, so passing "ar" everywhere is safe.
 */
export function bookingHoursDurationParams(
  hours: number,
  language: string,
): { hours: number; hoursLabel: string } {
  const raw = Number(hours);
  const safe = Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
  const whole = Number.isInteger(safe);
  if (language.startsWith("ar")) {
    return { hours: safe, hoursLabel: whole ? arabicHoursBeforeLabel(safe) : `${safe} ساعة` };
  }
  return { hours: safe, hoursLabel: safe === 1 ? "1 hour" : `${safe} hours` };
}
