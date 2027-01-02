/**
 * #1075 journey 1: hourly babysitter — sign-up → apply → admin approve → customer from
 * /home → book → card pay → visit → review → earnings.
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport, finishWholeJourney } from "./wj-fixtures";
import type { LiveAdmin, LiveCustomer, LiveProvider } from "./wj-helpers";
import {
  adminApprove,
  providerSetAllWorkingHours,
  providerSignUpApplyBabysitting,
  customerSignUpWithProfile,
  findProviderOnHome,
  bookInHomeCard,
  completeInHomeVisitCardJourney,
} from "./wj-helpers";
import { serviceBySlug } from "../journeys/fixtures";

test("wj-01 babysitter by the hour: sign-up through earnings", async ({ browser }) => {
  const steps = new JourneySteps("wj-01-babysitter-hourly");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyBabysitting(browser, "wj01", steps);
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj01c", steps, { child: true });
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
