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
