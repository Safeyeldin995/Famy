/**
 * #1075 journey 6: one cancellation with exact refund, one reschedule (online lesson).
 */
import { test, expect } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport } from "./wj-fixtures";
import {
  adminApprove,
  providerSetAllWorkingHours,
  providerSignUpApplyBabysitting,
  customerSignUpWithProfile,
  findProviderOnHome,
  bookInHomeCard,
  payBookingCardIfNeeded,
  walletAvailable,
  bookingRow,
  assertProviderHomeBookingTruth,
  requestOnlineLessonFromTutor,
  providerSignUpApplyTeacher,
} from "./wj-helpers";
import {
  customerOpenBookingFromHome,
  customerOpenOnlineLessonFromHome,
  providerAcceptPendingOnHome,
} from "./wj-navigation";

test("wj-06a cancellation: card-paid babysitting refund amount", async ({ browser }) => {
  const steps = new JourneySteps("wj-06a-cancel-refund");
  const provider = await providerSignUpApplyBabysitting(browser, "wj06a", steps);
  await assertJourneyViewport(provider.page, steps);
  const admin = await adminApprove(browser, provider, steps);
  await providerSetAllWorkingHours(provider, steps);
  const customer = await customerSignUpWithProfile(browser, "wj06ac", steps);
  const card = await findProviderOnHome(customer.page, "babysitting", provider.fullName, steps);
  await card.click();
  const { bookingId, shownTotal } = await bookInHomeCard(
    customer.page,
    provider.fullName,
    new RegExp(customer.childName),
    steps,
    async (page) => {
      await page.getByRole("button", { name: new RegExp(customer.childName) }).click();
      await page.getByRole("button", { name: /فرد بالغ موجود/ }).click();
      await page
        .getByRole("group", { name: "المطلوب من الجليسة" })
        .getByRole("button", { name: "اللعب" })
        .click();
      await page
        .getByRole("group", { name: "من الموجود في المنزل؟" })
        .getByRole("button", { name: "يوجد أحد من العائلة" })
        .click();
      await page
        .getByRole("group", { name: "هل توجد حيوانات أليفة؟" })
        .getByRole("button", { name: "لا", exact: true })
        .click();
    },
  );
  await assertProviderHomeBookingTruth(
    provider.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  await providerAcceptPendingOnHome(provider.page, steps);
  await assertProviderHomeBookingTruth(
    provider.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  await customerOpenBookingFromHome(customer.page, steps);
  await payBookingCardIfNeeded(bookingId, shownTotal);
  await assertProviderHomeBookingTruth(
    provider.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-paid",
    "paid",
  );
  const beforeWallet = await walletAvailable(customer.userId);
  await customer.page
    .getByRole("button", { name: /^إلغاء الحجز/ })
    .first()
    .click();
  const dialog = customer.page
    .getByRole("dialog")
    .or(
      customer.page
        .locator("div.fixed.inset-0")
        .filter({ has: customer.page.getByRole("combobox") }),
    )
    .first();
  await dialog.getByRole("combobox").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: /^تأكيد/ }).click();
  await expect
    .poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 })
    .toBe("cancelled");
  await steps.snap(customer.page, "cancelled");
  const afterWallet = await walletAvailable(customer.userId);
  expect(afterWallet - beforeWallet).toBe(shownTotal);
  await admin.context.close();
  await provider.context.close();
  await customer.context.close();
});

test("wj-06b reschedule online lesson", async ({ browser }) => {
  const steps = new JourneySteps("wj-06b-reschedule");
  const provider = await providerSignUpApplyTeacher(browser, "wj06b", steps, {
    serviceSlug: "language-learning",
    mode: "online",
  });
  await assertJourneyViewport(provider.page, steps);
  const admin = await adminApprove(browser, provider, steps);
  const customer = await customerSignUpWithProfile(browser, "wj06bc", steps);
  const bookingId = await requestOnlineLessonFromTutor(
    customer.page,
    "languages",
    provider.fullName,
    customer.childName,
    "تعلم لغات",
    steps,
  );
  await assertProviderHomeBookingTruth(
    provider.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  await providerAcceptPendingOnHome(provider.page, steps);
  await assertProviderHomeBookingTruth(
    provider.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  await customerOpenOnlineLessonFromHome(customer.page, steps);
  await customer.page.getByRole("button", { name: "طلب موعد آخر" }).click();
  await customer.page.locator("#booking-date button").nth(4).click();
  await customer.page.locator(".booking-times button:enabled").first().click();
  await customer.page.getByRole("button", { name: "إرسال الطلب" }).click();
  await provider.page.goto("/pro");
  await provider.page.getByRole("button", { name: "قبول", exact: true }).click();
  await steps.snap(customer.page, "rescheduled");
  await admin.context.close();
  await provider.context.close();
  await customer.context.close();
});
