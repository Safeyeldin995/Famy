/**
 * #1075 journey 6: one cancellation with exact refund, one reschedule (online lesson).
 */
import { test, expect } from "./wj-fixtures";
import { JourneySteps } from "./wj-fixtures";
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
} from "./wj-helpers";
import { openAsProvider } from "../journeys/fixtures";
import { requestOnlineLessonFromTutor, providerSignUpApplyTeacher } from "./wj-helpers";

test("wj-06a cancellation: card-paid babysitting refund amount", async ({ browser }) => {
  const steps = new JourneySteps("wj-06a-cancel-refund");
  const provider = await providerSignUpApplyBabysitting(browser, "wj06a", steps);
  await adminApprove(browser, provider.account, provider.providerId, steps);
  await providerSetAllWorkingHours(browser, provider.account, steps);
  const customer = await customerSignUpWithProfile(browser, "wj06ac", steps);
  const card = await findProviderOnHome(customer.page, "babysitting", provider.fullName, steps);
  await card.click();
  const { bookingId, shownTotal } = await bookInHomeCard(
    customer.page,
    provider.providerId,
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
    browser,
    provider.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  const pro = await openAsProvider(browser, provider.account);
  await pro.page.goto(`/pro/booking/${bookingId}`);
  await pro.page.getByRole("button", { name: "اقبل الطلب", exact: true }).click();
  await pro.context.close();
  await assertProviderHomeBookingTruth(
    browser,
    provider.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  const proPaid = await openAsProvider(browser, provider.account);
  await customer.page.goto(`/booking/${bookingId}`);
  await payBookingCardIfNeeded(bookingId, shownTotal);
  await assertProviderHomeBookingTruth(
    browser,
    provider.account,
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
  await proPaid.context.close();
  await customer.context.close();
});

test("wj-06b reschedule online lesson", async ({ browser }) => {
  const steps = new JourneySteps("wj-06b-reschedule");
  const provider = await providerSignUpApplyTeacher(browser, "wj06b", steps, {
    serviceSlug: "language-learning",
    mode: "online",
  });
  await adminApprove(browser, provider.account, provider.providerId, steps);
  const customer = await customerSignUpWithProfile(browser, "wj06bc", steps);
  const bookingId = await requestOnlineLessonFromTutor(
    customer.page,
    provider.fullName,
    customer.childName,
    "تعلم لغات",
    steps,
  );
  await assertProviderHomeBookingTruth(
    browser,
    provider.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  const tutor = await openAsProvider(browser, provider.account);
  await tutor.page.goto(`/online/lessons/${bookingId}`);
  await tutor.page.getByRole("button", { name: "اقبل الطلب", exact: true }).click();
  await tutor.context.close();
  await assertProviderHomeBookingTruth(
    browser,
    provider.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  const tutor2 = await openAsProvider(browser, provider.account);
  await customer.page.goto(`/online/lessons/${bookingId}`);
  await customer.page.getByRole("button", { name: "طلب موعد آخر" }).click();
  await customer.page.locator("#booking-date button").nth(4).click();
  await customer.page.locator(".booking-times button:enabled").first().click();
  await customer.page.getByRole("button", { name: "إرسال الطلب" }).click();
  await tutor2.page.reload();
  await tutor2.page.getByRole("button", { name: "قبول", exact: true }).click();
  await steps.snap(customer.page, "rescheduled");
  await tutor2.context.close();
  await customer.context.close();
});
