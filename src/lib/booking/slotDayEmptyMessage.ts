import { arabicHoursBeforeLabel } from "../i18n/arabicHours";
import type { SlotDayEmptyReason } from "./slotDayEmpty";

export function slotDayEmptyMessageKey(reason: SlotDayEmptyReason): string | null {
  switch (reason.kind) {
    case "has_slots":
      return null;
    case "min_notice":
      return "bookFlow.noSlotsMinNotice";
    case "day_off":
      return "bookFlow.noSlotsDayOff";
    case "vacation":
    case "vacation_mode":
      return "bookFlow.noSlotsVacation";
    case "fully_booked":
      return "bookFlow.noSlotsFullyBooked";
    case "provider_inactive":
      return "bookFlow.noSlotsUnavailable";
    default:
      return "customerRound2.noSlots";
  }
}

export function slotDayEmptyMessageParams(
  reason: SlotDayEmptyReason,
  language: string,
): Record<string, string | number> {
  if (reason.kind === "min_notice") {
    const hoursBefore = language.startsWith("ar")
      ? arabicHoursBeforeLabel(reason.noticeHours)
      : reason.noticeHours === 1
        ? "1 hour"
        : `${reason.noticeHours} hours`;
    return { hours: reason.noticeHours, hoursBefore };
  }
  return {};
}

export function nearestBookableDayLabel(
  day: Date,
  locale: string,
  cairoTime: boolean,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  void cairoTime;
  const when = day.toLocaleDateString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return t("bookFlow.nearestAvailableDay", { when });
}
