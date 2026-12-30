/**
 * #1075 journey 4: Quran at home and Quran online (expected red on #1073 / #1074 until fixed).
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport, finishWholeJourney } from "./wj-fixtures";
import type { LiveAdmin, LiveCustomer, LiveProvider } from "./wj-helpers";
import {
  approveProviderIfNew,
  providerSetAllWorkingHours,
  providerSignUpApplyTeacher,
  providerOnboardingOrSeed,
  customerHomeDoor,
  customerSignUpWithProfile,
  findProviderOnHome,
  completeOnlineCardLesson,
  requestOnlineLessonFromTutor,
} from "./wj-helpers";

test("wj-04a quran at home", async ({ browser }) => {
  const steps = new JourneySteps("wj-04a-quran-inhome");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  try {
    const onboarding = await providerOnboardingOrSeed(
      browser,
      steps,
      () =>
        providerSignUpApplyTeacher(browser, "wj04a", steps, {
          serviceSlug: "quran-lessons",
          mode: "in_person",
        }),
      "tutor",
    );
    provider = onboarding.provider;
    await assertJourneyViewport(provider.page, steps);
    admin = await approveProviderIfNew(browser, provider, onboarding.newSignupOk, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj04ac", steps);
    const card = await findProviderOnHome(
      customer.page,
      customerHomeDoor("quran", onboarding.newSignupOk),
      provider.fullName,
      steps,
    );
    await card.click();
    await steps.snap(customer.page, "quran-provider-profile");
  } finally {
    await finishWholeJourney(steps, [admin?.context, provider?.context, customer?.context]);
  }
});

test("wj-04b quran online", async ({ browser }) => {
  const steps = new JourneySteps("wj-04b-quran-online");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  try {
    const onboarding = await providerOnboardingOrSeed(
      browser,
      steps,
      () =>
        providerSignUpApplyTeacher(browser, "wj04b", steps, {
          serviceSlug: "quran-lessons",
          mode: "online",
        }),
      "tutor",
    );
    provider = onboarding.provider;
    await assertJourneyViewport(provider.page, steps);
    admin = await approveProviderIfNew(browser, provider, onboarding.newSignupOk, steps);
    customer = await customerSignUpWithProfile(browser, "wj04bc", steps);
    const bookingId = await requestOnlineLessonFromTutor(
      customer.page,
      "quran",
      provider.fullName,
      customer.childName,
      "تحفيظ قرآن وتجويد",
      steps,
    );
    await completeOnlineCardLesson(provider, customer, bookingId, steps);
  } finally {
    await finishWholeJourney(steps, [admin?.context, provider?.context, customer?.context]);
  }
});
