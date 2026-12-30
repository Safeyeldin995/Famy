/**
 * #1075 journey 1: hourly babysitter — sign-up → apply → admin approve → customer from
 * /home → book → card pay → visit → review → earnings.
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport } from "./wj-fixtures";
import {
  adminApprove,
  providerSetAllWorkingHours,
  providerSignUpApplyBabysitting,
  customerSignUpWithProfile,
  findProviderOnHome,
  bookInHomeCard,
  completeInHomeVisitCardJourney,
} from "./wj-helpers";

test("wj-01 babysitter by the hour: sign-up through earnings", async ({ browser }) => {
  const steps = new JourneySteps("wj-01-babysitter-hourly");
  const provider = await providerSignUpApplyBabysitting(browser, "wj01", steps);
  await assertJourneyViewport(provider.page, steps);
  const admin = await adminApprove(browser, provider, steps);
  await providerSetAllWorkingHours(provider, steps);
  const customer = await customerSignUpWithProfile(browser, "wj01c", steps, { child: true });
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
  await completeInHomeVisitCardJourney(provider, customer, bookingId, shownTotal, steps);
  await admin.context.close();
  await provider.context.close();
  await customer.context.close();
});
