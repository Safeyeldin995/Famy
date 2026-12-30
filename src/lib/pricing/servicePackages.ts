import { bookingHoursDurationParams } from "../i18n/arabicHours";

export type PackageService = {
  pricing_model?: string | null;
  duration_min?: number | null;
  fixed_start_time?: string | null;
  slug?: string | null;
};

function packageEndMinutes(service: PackageService): number {
  const [hours, minutes] = (service.fixed_start_time ?? "00:00").split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0) + (service.duration_min ?? 0);
}

/** True when a fixed package ends after midnight Cairo (exclusive of exactly 24:00). */
export function packageCrossesMidnight(service: PackageService): boolean {
  if (!service.fixed_start_time) return false;
  return packageEndMinutes(service) > 1440;
}

/** Evening start through the next morning (e.g. 18:00–06:00 elder overnight). */
export function isEveningToMorningPackage(service: PackageService): boolean {
  if (!service.fixed_start_time || !packageCrossesMidnight(service)) return false;
  const [startHour] = service.fixed_start_time.split(":").map(Number);
  const [endHour] = packageDisplayEnd(service).split(":").map(Number);
  return startHour >= 18 && endHour > 0 && endHour <= 12;
}

/** End clock time for labels and provider copy; next-calendar-day time when the package crosses midnight. */
export function packageDisplayEnd(service: PackageService): string {
  if (!service.fixed_start_time) return packageEndTime(service);
  const end = packageEndMinutes(service);
  if (end > 1440) {
    const next = end - 1440;
    return `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
  }
  return packageEndTime(service);
}

export function isFixedPackage(service: PackageService | null | undefined) {
  return service?.pricing_model === "fixed";
}

export function serviceQuote(
  service: PackageService | null | undefined,
  rate: number,
  hourlyDuration: number,
) {
  const fixed = isFixedPackage(service);
  return {
    durationMinutes: fixed ? (service?.duration_min ?? 0) : hourlyDuration * 60,
    subtotal: fixed ? rate : rate * hourlyDuration,
  };
}

/**
 * `hours` feeds the English strings; `hoursLabel` is the Arabic duration («ساعتين», «3 ساعات»)
 * used only by the Arabic strings, so callers never need to pass the language.
 */
export function packageLabel(service: PackageService, _language?: string) {
  const hours = (service.duration_min ?? 0) / 60;
  const { hoursLabel } = bookingHoursDurationParams(hours, "ar");
  const start = service.fixed_start_time?.slice(0, 5);
  if (start === "18:00" && hours === 6) return { key: "packages.overnight", values: {} };
  if (!start && hours === 8) return { key: "packages.fullDay", values: {} };
  const end = start ? packageDisplayEnd(service) : undefined;
  if (start && packageCrossesMidnight(service)) {
    return { key: "packages.timedNextDay", values: { hours, hoursLabel, start, end } };
  }
  return {
    key: start ? "packages.timed" : "packages.continuous",
    values: { hours, hoursLabel, start, end },
  };
}

export function servicePriceUnit(service: PackageService) {
  if (!isFixedPackage(service)) return { key: "pricePicker.hourUnit", values: {} };
  const label = packageLabel(service);
  return { key: `${label.key}Unit`, values: label.values };
}

export function packageEndTime(service: PackageService) {
  const end = packageEndMinutes(service);
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

/** A chosen calendar date denotes Cairo's date for fixed packages, even on a device abroad. */
export function cairoWallTime(date: Date, time: string): Date {
  const [hour, minute] = time.split(":").map(Number);
  const wall = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute);
  let instant = wall;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (let pass = 0; pass < 3; pass++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(instant)).map((p) => [p.type, p.value]),
    );
    const represented = Date.UTC(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour,
      +parts.minute,
      +parts.second,
    );
    instant += wall - represented;
  }
  return new Date(instant);
}

export function filterFixedStartSlots<T extends { start: Date }>(
  slots: T[],
  service: PackageService | null | undefined,
): T[] {
  if (!isFixedPackage(service) || !service?.fixed_start_time) return slots;
  const time = service.fixed_start_time.slice(0, 5);
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return slots.filter(
    (slot) => formatter.format(slot.start) === time && slot.start.getSeconds() === 0,
  );
}

/** Align the slot grid to a package's fixed start, rather than to rule.start_time. */
export function packageRuleStart(ruleStart: string, fixedStart?: string | null): string | null {
  if (!fixedStart) return ruleStart;
  return fixedStart.slice(0, 5) >= ruleStart.slice(0, 5) ? fixedStart : null;
}
