import type { TranslateFn } from "../i18n/translateFn";
import { bookingHoursDurationParams } from "../i18n/arabicHours";
import {
  isFixedPackage,
  packageDisplayEnd,
  type PackageService,
} from "../pricing/servicePackages";
import { isTutoringCategorySlug } from "../tutoring/teachingCapabilities";

export function packageClockLabel(value: string, t: TranslateFn): string {
  const [hours, minutes] = value.split(":").map(Number);
  const hour = hours % 24;
  if (hour === 0 && minutes === 0) return t("providerApply.subtitles.midnight");
  const time = `${hour % 12 || 12}${minutes ? `:${String(minutes).padStart(2, "0")}` : ""}`;
  return t(`providerApply.subtitles.${hour < 12 ? "morning" : "evening"}`, { time });
}

/** Full-word clock labels for night package units (e.g. «6 مساء – 6 صباحا»). */
export function packageNightClockLabel(value: string, t: TranslateFn): string {
  const [hours, minutes] = value.split(":").map(Number);
  const hour = hours % 24;
  if (hour === 0 && minutes === 0) return t("providerApply.subtitles.midnight");
  const displayHour = hour % 12 || 12;
  const withMinutes = minutes
    ? `${displayHour}:${String(minutes).padStart(2, "0")}`
    : String(displayHour);
  if (hour < 12) {
    return t("providerApply.subtitles.nightMorning", { hour: withMinutes });
  }
  return t("providerApply.subtitles.nightEvening", { hour: withMinutes });
}

export function applyServiceSubtitle(
  service: PackageService & { category?: { slug?: string | null } | null },
  t: TranslateFn,
): string {
  if (isTutoringCategorySlug(service.category?.slug)) return t("providerApply.subtitles.tutoring");
  if (!isFixedPackage(service)) return t("providerApply.subtitles.hourly");
  if (service.fixed_start_time) {
    return t("providerApply.subtitles.timed", {
      start: packageClockLabel(service.fixed_start_time, t),
      end: packageClockLabel(packageDisplayEnd(service), t),
    });
  }
  return t(
    "providerApply.subtitles.continuous",
    bookingHoursDurationParams((service.duration_min ?? 0) / 60, "ar"),
  );
}