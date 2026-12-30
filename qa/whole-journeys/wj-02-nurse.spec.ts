/**
 * #1075 journey 2: nurse — daily care, home nursing visit, overnight (مبيت ليلي).
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport, finishWholeJourney } from "./wj-fixtures";
import type { LiveAdmin, LiveCustomer, LiveProvider } from "./wj-helpers";
import {
  approveProviderIfNew,
  providerSetAllWorkingHours,
  providerSignUpApplyElder,
  providerOnboardingOrSeed,
  customerHomeDoor,
  customerSignUpWithProfile,
  findProviderOnHome,
  bookInHomeCard,
  completeInHomeVisitCardJourney,
} from "./wj-helpers";
import { serviceBySlug } from "../journeys/fixtures";

const chip = (page: import("@playwright/test").Page, name: string) =>
  page.locator("#elder-care-details").getByRole("button", { name, exact: true });

async function nurseJourney(
  browser: import("@playwright/test").Browser,
  journeyId: string,
  serviceSlug: string,
  beforeReview?: (page: import("@playwright/test").Page) => Promise<void>,
) {
  const steps = new JourneySteps(journeyId);
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  try {
    const onboarding = await providerOnboardingOrSeed(
      browser,
      steps,
      () =>
        providerSignUpApplyElder(browser, journeyId, steps, {
          careType: "nurse",
          serviceSlugs: [serviceSlug],
        }),
      "tutor",
    );
    provider = onboarding.provider;
    await assertJourneyViewport(provider.page, steps);
    admin = await approveProviderIfNew(browser, provider, onboarding.newSignupOk, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, `${journeyId}c`, steps, {
      child: false,
      elder: true,
    });
    const card = await findProviderOnHome(
      customer.page,
      customerHomeDoor("elderly-care", onboarding.newSignupOk),
      provider.fullName,
      steps,
    );
    const svc = await serviceBySlug(serviceSlug);
    await customer.page
      .locator(".customer-filter-picker")
      .first()
      .getByRole("button")
      .first()
      .click();
    await customer.page
      .getByRole("option", { name: svc.name_ar })
      .or(customer.page.getByRole("button", { name: svc.name_ar }))
      .first()
      .click();
    await card.click();
    const elder = customer.elderName ?? "نادية";
    const { bookingId, shownTotal } = await bookInHomeCard(
      customer.page,
      provider.fullName,
      new RegExp(elder),
      steps,
      async (page) => {
        await page.getByRole("button", { name: new RegExp(elder) }).click();
        if (beforeReview) await beforeReview(page);
        else {
          await chip(page, "لا يهم").click();
          await chip(page, "يوجد أحد من العائلة").click();
        }
      },
    );
    await completeInHomeVisitCardJourney(provider, customer, bookingId, shownTotal, steps);
  } finally {
    await finishWholeJourney(steps, [admin?.context, provider?.context, customer?.context]);
  }
}

test("wj-02a nurse daily care", async ({ browser }) => {
  await nurseJourney(browser, "wj-02a-nurse-daily", "elderly-daily-assistance", async (page) => {
    await chip(page, "قياس ضغط الدم").click();
    await chip(page, "لا").click();
    await chip(page, "يوجد أحد من العائلة").click();
  });
});

test("wj-02b nurse home nursing visit", async ({ browser }) => {
  await nurseJourney(browser, "wj-02b-nurse-visit", "elderly-companionship", async (page) => {
    await chip(page, "حقن").click();
    await chip(page, "نعم").click();
    await chip(page, "يوجد أحد من العائلة").click();
  });
});

test("wj-02c nurse overnight مبيت ليلي", async ({ browser }) => {
  await nurseJourney(browser, "wj-02c-nurse-overnight", "elderly-overnight-assistance");
});
