/**
 * One UI check per open product issue found by hand (whole journeys gate). Each leaves a picture.
 */
import type { Page } from "@playwright/test";
import { expect as pwExpect } from "@playwright/test";
import type { JourneySteps } from "./wj-fixtures";
import { productFault } from "./wj-fixtures";

export async function checkPriceUnitHourlyOnApply(page: Page, steps: JourneySteps) {
  const unitText = await page.locator("#apply-services").innerText();
  if (/الحصة/.test(unitText) && !/ساعة/.test(unitText)) {
    await steps.snap(page, "fault-1067-price-unit");
    productFault(1067, "babysitting apply shows ج.م / الحصة instead of ج.م / ساعة");
  }
}

export async function checkElderGenderNotOnBookingStep(page: Page, steps: JourneySteps) {
  if (
    await page
      .getByText("جنس مقدم الرعاية")
      .isVisible()
      .catch(() => false)
  ) {
    await steps.snap(page, "fault-1071-caregiver-gender");
    productFault(1071, "elder care asks caregiver gender on booking step instead of search");
  }
}

export async function checkTeacherSubjectPriceOnApply(page: Page, steps: JourneySteps) {
  const later = page.getByTestId("apply-price-later");
  if (await later.isVisible().catch(() => false)) {
    await steps.snap(page, "fault-1073-teaching-price");
    productFault(1073, "application still defers teaching subject and price until after submit");
  }
  const teaching = page.getByText(/المادة|مجموعة المواد|السعر/);
  if ((await teaching.count()) === 0) {
    await steps.snap(page, "fault-1073-no-teaching-row");
    productFault(1073, "tutor apply has no subject/price row on step 2");
  }
}

export async function checkBookingSlotNoticeOrGranularity(page: Page, steps: JourneySteps) {
  const times = page.locator(".booking-times button:enabled");
  const count = await times.count();
  if (count === 0) {
    const body = await page.getByRole("main").innerText();
    if (!/إشعار|موعد مناسب|أقرب موعد|لا يوجد موعد/.test(body)) {
      await steps.snap(page, "fault-1076-no-slot-reason");
      productFault(1076, "empty booking day gives no reason or nearest-slot action");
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
    await steps.snap(page, "fault-1076-slot-granularity");
    productFault(1076, "booking times do not offer 30-minute start grid");
  }
}

export async function checkAvailabilitySaveSurvivesReload(proPage: Page, steps: JourneySteps) {
  await proPage.goto("/pro");
  const hours = proPage
    .getByRole("link", { name: "مواعيد العمل" })
    .or(proPage.getByRole("button", { name: "مواعيد العمل" }))
    .first();
  if (!(await hours.isVisible().catch(() => false))) return;
  await hours.click();
  const save = proPage.getByRole("button", { name: "حفظ", exact: true });
  if (!(await save.isVisible().catch(() => false))) return;
  const before = await proPage.locator("button[aria-pressed=true]").count();
  await save.click();
  await pwExpect(proPage.getByText("تم الحفظ"))
    .toBeVisible({ timeout: 15_000 })
    .catch(async () => {
      await steps.snap(proPage, "fault-1079-no-save-confirm");
      productFault(1079, "provider availability save shows no success confirmation");
    });
  await proPage.reload();
  const after = await proPage.locator("button[aria-pressed=true]").count();
  if (before > 0 && after === 0) {
    await steps.snap(proPage, "fault-1079-rules-lost");
    productFault(1079, "booking rules or hours lost after reload on availability page");
  }
  await steps.snap(proPage, "check-1079-availability-reload");
}

export async function checkLessonPageCustomer(page: Page, steps: JourneySteps) {
  await pwExpect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  const broken = page.getByText(/undefined|NaN|Error|خطأ غير متوقع/);
  if (await broken.isVisible().catch(() => false)) {
    await steps.snap(page, "fault-1080-lesson-page");
    productFault(1080, "online lesson page shows broken or English error copy");
  }
  await steps.snap(page, "check-1080-lesson-page");
}

export async function checkNoCancelAfterLessonStarted(page: Page, steps: JourneySteps) {
  const cancel = page.getByRole("button", { name: /^إلغاء/ });
  if (await cancel.isVisible().catch(() => false)) {
    await steps.snap(page, "fault-1086-cancel-visible");
    productFault(1086, "cancel control still shown after online lesson started");
  }
}

export async function checkLessonRoomAndSingleReport(page: Page, steps: JourneySteps) {
  const join = page.getByRole("button", { name: /انضم|ادخل|دخول الحصة/ });
  if (!(await join.isVisible().catch(() => false))) {
    await steps.snap(page, "fault-1087-no-room-entry");
    productFault(1087, "paid online lesson has no room entry on lesson page");
  }
  const reports = page.getByRole("button", { name: /بلّغ|إبلاغ|تقرير/ });
  if ((await reports.count()) > 1) {
    await steps.snap(page, "fault-1087-multiple-reports");
    productFault(1087, "more than one issue report entry on lesson page");
  }
  await steps.snap(page, "check-1087-lesson-room");
}
