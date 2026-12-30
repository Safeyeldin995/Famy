import type { TFunction } from "i18next";
import { bookingHoursDurationParams } from "../i18n/arabicHours";
import {
  isFixedPackage,
  packageDisplayEnd,
  type PackageService,
} from "@/lib/pricing/servicePackages";
import { isTutoringCategorySlug } from "../tutoring/teachingCapabilities";

export function packageClockLabel(value: string, t: TFunction): string {
  const [hours, minutes] = value.split(":").map(Number);
  const hour = hours % 24;
  if (hour === 0 && minutes === 0) return t("providerApply.subtitles.midnight");
  const time = `${hour % 12 || 12}${minutes ? `:${String(minutes).padStart(2, "0")}` : ""}`;
  return t(`providerApply.subtitles.${hour < 12 ? "morning" : "evening"}`, { time });
}

export function applyServiceSubtitle(
  service: PackageService & { category?: { slug?: string | null } | null },
  t: TFunction,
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
