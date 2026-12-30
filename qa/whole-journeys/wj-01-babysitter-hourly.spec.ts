/**
 * #1075 journey 1: hourly babysitter — sign-up → apply → admin approve → customer from
 * /home → book → card pay → visit → review → earnings.
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport, finishWholeJourney } from "./wj-fixtures";
import type { LiveAdmin, LiveCustomer, LiveProvider } from "./wj-helpers";
import {
  approveProviderIfNew,
  providerSetAllWorkingHours,
  providerSignUpApplyBabysitting,
  providerOnboardingOrSeed,
  customerHomeDoor,
  customerSignUpWithProfile,
  findProviderOnHome,
  bookInHomeCard,
  completeInHomeVisitCardJourney,
} from "./wj-helpers";

test("wj-01 babysitter by the hour: sign-up through earnings", async ({ browser }) => {
  const steps = new JourneySteps("wj-01-babysitter-hourly");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  try {
    const onboarding = await providerOnboardingOrSeed(
      browser,
      steps,
      () => providerSignUpApplyBabysitting(browser, "wj01", steps),
      "tutor",
    );
    provider = onboarding.provider;
    await assertJourneyViewport(provider.page, steps);
    admin = await approveProviderIfNew(browser, provider, onboarding.newSignupOk, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj01c", steps, { child: true });
    const card = await findProviderOnHome(
      customer.page,
      customerHomeDoor("babysitting", onboarding.newSignupOk),
      provider.fullName,
      steps,
    );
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
    await completeInHomeVisitCardJourney(provider, customer, bookingId, shownTotal, steps);
  } finally {
    await finishWholeJourney(steps, [admin?.context, provider?.context, customer?.context]);
  }
});
