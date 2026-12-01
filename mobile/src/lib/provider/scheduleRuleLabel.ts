import { arabicHoursBeforeLabel } from "@shared/i18n/arabicHours";

/** Chip text with real plurals: «من غير», «ساعتين», «3 ساعات», «ربع ساعة». */
export function scheduleRuleLabel(
  value: number,
  unitKey: "hoursUnit" | "minutes",
  language: string,
  t: (key: string) => string,
): string {
  const ar = language.startsWith("ar");
  if (unitKey === "hoursUnit") {
    if (value === 0) return t("scheduleUi.noNotice");
    if (ar) return arabicHoursBeforeLabel(value);
    return value === 1 ? "1 hour" : `${value} hours`;
  }
  if (value === 0) return t("scheduleUi.noBreak");
  if (value === 15) return t("scheduleUi.quarterHour");
  if (value === 30) return t("scheduleUi.halfHour");
  if (value % 60 === 0) {
    const hours = value / 60;
    if (ar) return arabicHoursBeforeLabel(hours);
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  return ar ? `${value} دقيقة` : `${value} min`;
}
