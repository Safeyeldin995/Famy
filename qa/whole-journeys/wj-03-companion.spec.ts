/**
 * #1075 journey 3: companion — daily care and doctor escort.
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport, finishWholeJourney } from "./wj-fixtures";
import type { LiveAdmin, LiveCustomer, LiveProvider } from "./wj-helpers";
import {
  adminApprove,
  providerSetAllWorkingHours,
  providerSignUpApplyElder,
  customerSignUpWithProfile,
  findProviderOnHome,
  bookInHomeCard,
  completeInHomeVisitCardJourney,
} from "./wj-helpers";
import { serviceBySlug } from "../journeys/fixtures";

const chip = (page: import("@playwright/test").Page, name: string) =>
  page.locator("#elder-care-details").getByRole("button", { name, exact: true });

test("wj-03a companion daily care", async ({ browser }) => {
  const steps = new JourneySteps("wj-03a-companion-daily");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyElder(browser, "wj03a", steps, {
      careType: "companion",
      serviceSlugs: ["elderly-daily-assistance"],
    });
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj03ac", steps, { elder: true });
    const card = await findProviderOnHome(customer.page, "elderly-care", provider.fullName, steps);
    const daily = await serviceBySlug("elderly-daily-assistance");
    await customer.page
      .locator(".customer-filter-picker")
      .first()
      .getByRole("button")
      .first()
      .click();
    await customer.page
      .getByRole("option", { name: daily.name_ar })
      .or(customer.page.getByRole("button", { name: daily.name_ar }))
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
        await chip(page, "قياس ضغط الدم").click();
        await chip(page, "لا").click();
        await chip(page, "يوجد أحد من العائلة").click();
      },
    );
    await completeInHomeVisitCardJourney(provider, customer, bookingId, shownTotal, steps);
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

test("wj-03b companion doctor escort", async ({ browser }) => {
  const steps = new JourneySteps("wj-03b-companion-escort");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyElder(browser, "wj03b", steps, {
      careType: "companion",
      serviceSlugs: ["elderly-doctor-escort"],
    });
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj03bc", steps, { elder: true });
    const card = await findProviderOnHome(customer.page, "elderly-care", provider.fullName, steps);
    const escort = await serviceBySlug("elderly-doctor-escort");
    await customer.page
      .locator(".customer-filter-picker")
      .first()
      .getByRole("button")
      .first()
      .click();
    await customer.page
      .getByRole("option", { name: escort.name_ar })
      .or(customer.page.getByRole("button", { name: escort.name_ar }))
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
        await chip(page, "يوجد أحد من العائلة").click();
      },
    );
    await completeInHomeVisitCardJourney(provider, customer, bookingId, shownTotal, steps);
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
