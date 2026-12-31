/**
 * #1075 journey 4: Quran at home and Quran online (expected red on #1073 / #1074 until fixed).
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

test("wj-04a quran at home", async ({ browser }) => {
  const steps = new JourneySteps("wj-04a-quran-inhome");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyTeacher(browser, "wj04a", steps, {
      serviceSlug: "quran-lessons",
      mode: "in_person",
    });
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    await providerSetAllWorkingHours(provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj04ac", steps);
    const card = await findProviderOnHome(customer.page, "quran", provider.fullName, steps);
    if (!card) return;
    await card.click();
    await steps.snap(customer.page, "quran-provider-profile");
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

test("wj-04b quran online", async ({ browser }) => {
  const steps = new JourneySteps("wj-04b-quran-online");
  let admin: LiveAdmin | undefined;
  let provider: LiveProvider | undefined;
  let customer: LiveCustomer | undefined;
  let journeyError: unknown;
  try {
    provider = await providerSignUpApplyTeacher(browser, "wj04b", steps, {
      serviceSlug: "quran-lessons",
      mode: "online",
    });
    await assertJourneyViewport(provider.page, steps);
    admin = await adminApprove(browser, provider, steps);
    customer = await customerSignUpWithProfile(browser, "wj04bc", steps);
    const bookingId = await requestOnlineLessonFromTutor(
      customer.page,
      "quran",
      provider.fullName,
      customer.childName,
      "تحفيظ قرآن وتجويد",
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
