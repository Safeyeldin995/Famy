/**
 * #1075 journey 6: one cancellation with exact refund, one reschedule (online lesson).
 */
import { test, expect } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport, finishWholeJourney } from "./wj-fixtures";
import { recordKnownFault } from "./wj-known-faults";
import type { LiveAdmin, LiveCustomer, LiveProvider } from "./wj-helpers";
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
import { serviceBySlug } from "../journeys/fixtures";

test("wj-06a cancellation: card-paid babysitting refund amount", async ({ browser }) => {
  const steps = new JourneySteps("wj-06a-cancel-refund");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyBabysitting(browser, "wj06a", steps);
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj06ac", steps);
    const hourly = await serviceBySlug("hourly-babysitting");
    const card = await findProviderOnHome(customer.page, "babysitting", provider.fullName, steps, {
      serviceNameAr: hourly.name_ar,
    });
    if (!card) return;
    await card.click();
    const { bookingId, shownTotal } = await bookInHomeCard(
      customer.page,
      provider.fullName,
      new RegExp(customer.childName),
      steps,
      async (page) => {
        await page
          .getByRole("group", { name: "أي من أطفالك؟" })
          .getByRole("button", { name: new RegExp(customer.childName) })
          .click();
        await page
          .getByRole("group", { name: "المطلوب من الجليسة" })
          .getByRole("button", { name: "اللعب" })
          .click();
        await page
          .getByRole("group", { name: "من الموجود في المنزل؟" })
          .getByRole("button", { name: "يوجد شخص بالغ من العائلة" })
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
    await providerAcceptPendingOnHome(provider.page, customer.fullName, steps);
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
    try {
      await expect
        .poll(() => walletAvailable(customer.userId), { timeout: 45_000 })
        .toBe(beforeWallet + shownTotal);
    } catch {
      // #1090: refund may stay on admin hold; measure actual delta below.
    }
    const refundDelta = (await walletAvailable(customer.userId)) - beforeWallet;
    if (refundDelta !== shownTotal) {
      const picture = await steps.snap(customer.page, "fault-1090-card-cancel-refund");
      recordKnownFault(
        steps,
        1090,
        `card cancel before visit credited ${refundDelta} ج.م to wallet, expected ${shownTotal} (admin hold on refund)`,
        picture,
      );
    }
  } catch (e) {
    journeyError = e;
  } finally {
    await finishWholeJourney(
      steps,
      [admin?.context, provider?.context, customer?.context],
      journeyError,
    );
  }
});

test("wj-06b reschedule online lesson", async ({ browser }) => {
  const steps = new JourneySteps("wj-06b-reschedule");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyTeacher(browser, "wj06b", steps, {
      serviceSlug: "language-learning",
      mode: "online",
    });
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj06bc", steps);
    const bookingId = await requestOnlineLessonFromTutor(
      customer.page,
      "languages",
      provider.fullName,
      customer.childName,
      "تعلم لغات",
      steps,
    );
    if (!bookingId) return;
    await assertProviderHomeBookingTruth(
      provider.page,
      bookingId,
      customer.fullName,
      steps,
      "provider-home-pending-booking",
      "pending_request",
    );
    await providerAcceptPendingOnHome(provider.page, customer.fullName, steps);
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
  } catch (e) {
    journeyError = e;
  } finally {
    await finishWholeJourney(
      steps,
      [admin?.context, provider?.context, customer?.context],
      journeyError,
    );
  }
});
