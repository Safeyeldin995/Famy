/**
 * #1075 journey 5: languages online and music at home.
 */
import { test } from "./wj-fixtures";
import { JourneySteps, assertJourneyViewport } from "./wj-fixtures";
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
  const provider = await providerSignUpApplyTeacher(browser, "wj05a", steps, {
    serviceSlug: "language-learning",
    mode: "online",
  });
  await assertJourneyViewport(provider.page, steps);
  const admin = await adminApprove(browser, provider, steps);
  const customer = await customerSignUpWithProfile(browser, "wj05ac", steps);
  const bookingId = await requestOnlineLessonFromTutor(
    customer.page,
    "languages",
    provider.fullName,
    customer.childName,
    "تعلم لغات",
    steps,
  );
  await completeOnlineCardLesson(provider, customer, bookingId, steps);
  await admin.context.close();
  await provider.context.close();
  await customer.context.close();
});

test("wj-05b music at home", async ({ browser }) => {
  const steps = new JourneySteps("wj-05b-music-inhome");
  const provider = await providerSignUpApplyTeacher(browser, "wj05b", steps, {
    serviceSlug: "music-lessons",
    mode: "in_person",
  });
  await assertJourneyViewport(provider.page, steps);
  const admin = await adminApprove(browser, provider, steps);
  await providerSetAllWorkingHours(provider, steps);
  const customer = await customerSignUpWithProfile(browser, "wj05bc", steps);
  const card = await findProviderOnHome(customer.page, "music", provider.fullName, steps);
  await card.click();
  await steps.snap(customer.page, "music-provider-profile");
  await admin.context.close();
  await provider.context.close();
  await customer.context.close();
});
