/**
 * One UI check per open product issue found by hand (whole journeys gate). Each leaves a picture.
 */
import type { Page } from "@playwright/test";
import { expect as pwExpect } from "@playwright/test";
import type { JourneySteps } from "./wj-fixtures";
import { recordKnownFault } from "./wj-known-faults";

export async function checkPriceUnitHourlyOnApply(page: Page, steps: JourneySteps) {
  const unitText = await page.locator("#apply-services").innerText();
  if (/الحصة/.test(unitText) && !/ساعة/.test(unitText)) {
    const picture = await steps.snap(page, "fault-1067-price-unit");
    recordKnownFault(
      steps,
      1067,
      "babysitting apply shows ج.م / الحصة instead of ج.م / ساعة",
      picture,
    );
  }
}

export async function checkElderGenderNotOnBookingStep(page: Page, steps: JourneySteps) {
  if (
    await page
      .getByText("جنس مقدم الرعاية")
      .isVisible()
      .catch(() => false)
  ) {
    const picture = await steps.snap(page, "fault-1071-caregiver-gender");
    recordKnownFault(
      steps,
      1071,
      "elder care asks caregiver gender on booking step instead of search",
      picture,
    );
  }
}

export async function checkTeacherSubjectPriceOnApply(page: Page, steps: JourneySteps) {
  const later = page.getByTestId("apply-price-later");
  if (await later.isVisible().catch(() => false)) {
    const picture = await steps.snap(page, "fault-1073-teaching-price");
    recordKnownFault(
      steps,
      1073,
      "application still defers teaching subject and price until after submit",
      picture,
    );
  }
  const teaching = page.getByText(/المادة|مجموعة المواد|السعر/);
  if ((await teaching.count()) === 0) {
    const picture = await steps.snap(page, "fault-1073-no-teaching-row");
    recordKnownFault(steps, 1073, "tutor apply has no subject/price row on step 2", picture);
  }
}

export async function checkBookingSlotNoticeOrGranularity(page: Page, steps: JourneySteps) {
  const times = page.locator(".booking-times button:enabled");
  const count = await times.count();
  if (count === 0) {
    const body = await page.getByRole("main").innerText();
    if (!/إشعار|موعد مناسب|أقرب موعد|لا يوجد موعد/.test(body)) {
      const picture = await steps.snap(page, "fault-1076-no-slot-reason");
      recordKnownFault(
        steps,
        1076,
        "empty booking day gives no reason or nearest-slot action",
        picture,
      );
    }
    return;
  }
  const labels = await times.allTextContents();
  const minutes = labels
    .map((t) => {
      const m = t.match(/(\d{1,2}):(\d{2})/);
      return m ? Number(m[2]) : null;
    })
    .filter((m): m is number => m !== null);
  const hasHalfHour = minutes.some((m) => m === 0 || m === 30);
  if (minutes.length >= 3 && !hasHalfHour) {
    const picture = await steps.snap(page, "fault-1076-slot-granularity");
    recordKnownFault(steps, 1076, "booking times do not offer 30-minute start grid", picture);
  }
}

export async function checkAvailabilitySaveSurvivesReload(proPage: Page, steps: JourneySteps) {
  if (!/\/pro\/(availability|setup\/hours)/.test(proPage.url())) {
    await proPage.goto("/pro/profile");
    const hours = proPage
      .getByRole("link", { name: "مواعيد العمل" })
      .or(proPage.getByRole("button", { name: "مواعيد العمل" }))
      .first();
    const hoursVisible = await hours.isVisible({ timeout: 30_000 }).catch(() => false);
    if (!hoursVisible) {
      const picture = await steps.snap(proPage, "fault-1079-no-hours-link");
      recordKnownFault(
        steps,
        1079,
        "provider profile has no مواعيد العمل link for availability check",
        picture,
      );
      return;
    }
    await hours.click();
    await proPage.waitForURL(/\/pro\/(availability|setup\/hours)/, { timeout: 30_000 });
  }
  const save = proPage
    .getByRole("button", { name: /حفظ الجدول|حفظ القواعد/ })
    .or(proPage.getByRole("button", { name: "حفظ", exact: true }))
    .first();
  if (!(await save.isVisible())) {
    const picture = await steps.snap(proPage, "fault-1079-no-save-button");
    recordKnownFault(steps, 1079, "availability screen missing حفظ button", picture);
    return;
  }
  const before = await proPage.locator("button[aria-pressed=true]").count();
  await save.click();
  const saved = await proPage
    .getByText("تم الحفظ")
    .isVisible({ timeout: 15_000 })
    .catch(() => false);
  if (!saved) {
    const picture = await steps.snap(proPage, "fault-1079-no-save-confirm");
    recordKnownFault(
      steps,
      1079,
      "provider availability save shows no success confirmation",
      picture,
    );
  }
  await proPage.reload();
  const after = await proPage.locator("button[aria-pressed=true]").count();
  if (before > 0 && after === 0) {
    const picture = await steps.snap(proPage, "fault-1079-rules-lost");
    recordKnownFault(
      steps,
      1079,
      "booking rules or hours lost after reload on availability page",
      picture,
    );
  }
  await steps.snap(proPage, "check-1079-availability-reload");
}

export async function checkLessonPageCustomer(page: Page, steps: JourneySteps) {
  await pwExpect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  const broken = page.getByText(/undefined|NaN|Error|خطأ غير متوقع/);
  if (await broken.isVisible().catch(() => false)) {
    const picture = await steps.snap(page, "fault-1080-lesson-page");
    recordKnownFault(steps, 1080, "online lesson page shows broken or English error copy", picture);
  }
  await steps.snap(page, "check-1080-lesson-page");
}

export async function checkNoCancelAfterLessonStarted(page: Page, steps: JourneySteps) {
  const cancel = page.getByRole("button", { name: /^إلغاء/ });
  if (await cancel.isVisible().catch(() => false)) {
    const picture = await steps.snap(page, "fault-1086-cancel-visible");
    recordKnownFault(
      steps,
      1086,
      "cancel control still shown after online lesson started",
      picture,
    );
  }
}

export async function checkLessonRoomAndSingleReport(page: Page, steps: JourneySteps) {
  const join = page.getByRole("button", { name: /انضم|ادخل|دخول الحصة/ });
  if (!(await join.isVisible().catch(() => false))) {
    const picture = await steps.snap(page, "fault-1087-no-room-entry");
    recordKnownFault(steps, 1087, "paid online lesson has no room entry on lesson page", picture);
  }
  const reports = page.getByRole("button", { name: /بلّغ|إبلاغ|تقرير/ });
  if ((await reports.count()) > 1) {
    const picture = await steps.snap(page, "fault-1087-multiple-reports");
    recordKnownFault(steps, 1087, "more than one issue report entry on lesson page", picture);
  }
  await steps.snap(page, "check-1087-lesson-room");
}
