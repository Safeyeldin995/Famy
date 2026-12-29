import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  formatProviderBookingWhen,
  providerStepOpensParts,
} from "@shared/provider/providerBookingWhen";
import { scheduleRuleLabel } from "../scheduleRuleLabel";

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), "utf8");
const journeyQueries = read("../journeyQueries.ts");
const bookingScreen = read("../../../app/(provider)/pro-booking/[id].tsx");
const payoutMethods = read("../../../components/provider/ProviderPayoutMethods.tsx");
const reportCard = read("../../../ui/lessons/LessonReportCard.tsx");
const hoursEditor = read("../../../ui/provider/WeeklyHoursEditor.tsx");
const documentCard = read("../../../ui/provider/DocumentUploadCard.tsx");
const helpScreen = read("../../../app/(provider)/pro-help.tsx");
const chatScreen = read("../../../app/(provider)/pro-chat/[id].tsx");
const scheduleScreen = read("../../../app/(provider)/schedule.tsx");

describe("#794 «تقييماتي»", () => {
  it("does not embed profiles through reviews_customer_id_fkey (it points at auth.users)", () => {
    expect(journeyQueries).toContain(
      'PROVIDER_MY_REVIEWS_COLUMNS = "id, rating, comment, created_at"',
    );
    expect(journeyQueries).toContain(".select(PROVIDER_MY_REVIEWS_COLUMNS)");
    expect(journeyQueries).not.toContain("reviews_customer_id_fkey(");
  });
});

describe("#806 provider booking dates and times", () => {
  it("writes one Cairo date with the hour, in both languages", () => {
    const iso = "2026-12-03T15:00:00.000Z"; // 5:00 PM Cairo
    expect(formatProviderBookingWhen(iso, "ar")).toBe("الخميس 3 ديسمبر، 5:00 م");
    expect(formatProviderBookingWhen(iso, "en")).toBe("Thursday, December 3, 5:00 PM");
  });

  it("names the opening time of a greyed step", () => {
    const opens = new Date("2026-12-03T14:00:00.000Z");
    expect(providerStepOpensParts(opens, "ar", new Date("2026-12-03T08:00:00.000Z"))).toEqual({
      today: true,
      date: "الخميس 3 ديسمبر",
      time: "4:00 م",
    });
    expect(providerStepOpensParts(opens, "ar", new Date("2026-12-01T08:00:00.000Z")).today).toBe(
      false,
    );
  });

  it("labels rows «الميعاد» and «المدة», not a duration called «الوقت»", () => {
    expect(bookingScreen).toContain('t("pro.booking.when")');
    expect(bookingScreen).toContain('t("pro.booking.duration")');
    expect(bookingScreen).not.toContain('t("pro.booking.time")');
  });

  it("loads every saved interval into the schedule editor", () => {
    expect(scheduleScreen).toContain("editableWorkingRules");
  });

  it("schedule chips use real plurals", () => {
    const t = (key: string) =>
      (
        ({
          "scheduleUi.noNotice": "من غير",
          "scheduleUi.noBreak": "من غير راحة",
          "scheduleUi.quarterHour": "ربع ساعة",
          "scheduleUi.halfHour": "نص ساعة",
        }) as Record<string, string>
      )[key] ?? key;
    expect([0, 1, 2, 3, 6, 12, 24].map((h) => scheduleRuleLabel(h, "hoursUnit", "ar", t))).toEqual([
      "من غير",
      "ساعة",
      "ساعتين",
      "3 ساعات",
      "6 ساعات",
      "12 ساعة",
      "24 ساعة",
    ]);
    expect([0, 15, 30, 60].map((m) => scheduleRuleLabel(m, "minutes", "ar", t))).toEqual([
      "من غير راحة",
      "ربع ساعة",
      "نص ساعة",
      "ساعة",
    ]);
  });
});

describe("#754 booking steps", () => {
  it("asks before each step and says when a greyed step opens", () => {
    for (const step of ["on_the_way", "arrived", "in_progress", "completion_requested"]) {
      expect(bookingScreen).toContain(`setPendingStep("${step}")`);
      expect(bookingScreen).not.toContain(`run("${step}")`);
    }
    expect(bookingScreen).toContain("<ConfirmSheet");
    expect(bookingScreen).toContain("pro.booking.opensAtToday");
  });
});

describe("#758 contact rows", () => {
  it("formats the phone, gives a 48px target and reports failed opens", () => {
    expect(bookingScreen).toContain("formatEgyptPhoneDisplay");
    expect(bookingScreen).toContain('t("pro.booking.callCustomer")');
    expect(bookingScreen).toContain("pro.booking.callFailed");
    expect(bookingScreen).toContain("pro.booking.mapFailed");
    expect(bookingScreen).not.toContain(".catch(() => undefined)}");
  });
});

describe("#755 payout methods", () => {
  it("confirms before removing and uses the +20 phone field", () => {
    expect(payoutMethods).toContain("setConfirmRemove(r)");
    expect(payoutMethods).toContain("payout.pro.removeConfirmTitle");
    expect(payoutMethods).toContain("<PhoneField");
    expect(payoutMethods).toContain("minHeight: 44");
  });
});

describe("#756 / #759 schedule", () => {
  it("guards unsaved hours and confirms vacation mode", () => {
    expect(scheduleScreen).toContain("usePreventRemove(hoursDirty");
    expect(scheduleScreen).toContain("scheduleUi.vacationConfirmTitle");
  });

  it("asks before overwriting per-day hours and restores them on untick", () => {
    expect(hoursEditor).toContain("perDayBeforeShared");
    expect(hoursEditor).toContain("scheduleUi.sameHoursConfirm");
  });

  it("names the first shown day on copy and confirms when other days differ", () => {
    expect(hoursEditor).toContain("providerProfileV3.days.d");
    expect(hoursEditor).toContain("scheduleUi.copyDayHoursToAll");
    expect(hoursEditor).toContain("copySourceWeekday");
    expect(hoursEditor).toContain("scheduleUi.copyDayConfirm");
    expect(hoursEditor).toContain("copyDayToAll");
  });
});

describe("#757 lesson report draft", () => {
  it("keeps a per-booking draft and shows send failures inline", () => {
    expect(reportCard).toContain("famy:lesson-report-draft:");
    expect(reportCard).toContain("AsyncStorage.setItem(draftKey");
    expect(reportCard).toContain("lessonReport.write.sendFailed");
    expect(reportCard).not.toContain("Alert.alert");
  });
});

describe("#753 document upload", () => {
  it("offers the camera first", () => {
    expect(documentCard).toContain("launchCameraAsync");
    expect(documentCard).toContain("requestCameraPermissionsAsync");
    expect(documentCard).toContain("providerDocuments.takePhoto");
  });
});

describe("#807 provider help and chat", () => {
  it("shows provider questions and a provider-facing chat notice with a way back", () => {
    expect(helpScreen).toContain('audience="provider"');
    expect(chatScreen).toContain("bookingChat.unavailableBodyProvider");
    expect(chatScreen).toContain("bookingChat.backToMessages");
  });
});
