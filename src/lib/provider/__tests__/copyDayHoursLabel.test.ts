import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";

afterEach(async () => {
  await i18n.changeLanguage("ar");
});

function copyDayButtonLabel(weekday: number, language: string) {
  return i18n.t("scheduleUi.copyDayHoursToAll", {
    day: i18n.t(`providerProfileV3.days.d${weekday}`, { lng: language }),
    lng: language,
  });
}

describe("copy day hours button label", () => {
  it.each([
    ["ar", 6, "انسخ مواعيد السبت إلى كل الأيام"],
    ["en", 6, "Copy Saturday hours to all days"],
    ["ar", 0, "انسخ مواعيد الأحد إلى كل الأيام"],
    ["en", 0, "Copy Sunday hours to all days"],
  ] as const)("uses the long day name (%s, weekday %s)", (language, weekday, expected) => {
    expect(copyDayButtonLabel(weekday, language)).toBe(expected);
    expect(i18n.t(`providerProfileV3.days.d${weekday}`, { lng: language })).toBe(
      language === "ar"
        ? weekday === 6
          ? "السبت"
          : "الأحد"
        : weekday === 6
          ? "Saturday"
          : "Sunday",
    );
  });
});
