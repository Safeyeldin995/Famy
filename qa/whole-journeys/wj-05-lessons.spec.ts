/**
 * #1075 journey 5: languages online and music at home.
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport, finishWholeJourney } from "./wj-fixtures";
import type { LiveAdmin, LiveCustomer, LiveProvider } from "./wj-helpers";
import {
  adminApprove,
  providerSetAllWorkingHours,
  providerSignUpApplyTeacher,
  customerSignUpWithProfile,
  findProviderOnHome,
  completeOnlineCardLesson,
  requestOnlineLessonFromTutor,
} from "./wj-helpers";

test("wj-05a languages online", async ({ browser }) => {
  const steps = new JourneySteps("wj-05a-languages-online");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyTeacher(browser, "wj05a", steps, {
      serviceSlug: "language-learning",
      mode: "online",
    });
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj05ac", steps);
    const bookingId = await requestOnlineLessonFromTutor(
      customer.page,
      "languages",
      provider.fullName,
      customer.childName,
      "تعلم لغات",
      steps,
    );
    if (bookingId) await completeOnlineCardLesson(provider, customer, bookingId, steps);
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

test("wj-05b music at home", async ({ browser }) => {
  const steps = new JourneySteps("wj-05b-music-inhome");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyTeacher(browser, "wj05b", steps, {
      serviceSlug: "music-lessons",
      mode: "in_person",
    });
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj05bc", steps);
    const card = await findProviderOnHome(customer.page, "music", provider.fullName, steps);
    if (!card) return;
    await card.click();
    await steps.snap(customer.page, "music-provider-profile");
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
