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
  const beneficiaryStep = page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 });
  if (!(await beneficiaryStep.isVisible({ timeout: 500 }).catch(() => false))) return;
  await pwExpect(beneficiaryStep).toBeVisible({ timeout: 30_000 });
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
  const step2 = page.getByText("الخطوة 2 من 3");
  if (!(await step2.isVisible({ timeout: 500 }).catch(() => false))) return;
  await pwExpect(step2).toBeVisible({ timeout: 30_000 });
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
