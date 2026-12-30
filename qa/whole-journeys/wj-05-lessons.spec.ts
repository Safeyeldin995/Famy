/**
 * #1075 journey 5: languages online and music at home.
 */
import { test } from "./wj-fixtures";
import { JourneySteps } from "./wj-fixtures";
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
  await adminApprove(browser, provider.account, provider.providerId, steps);
  const customer = await customerSignUpWithProfile(browser, "wj05ac", steps);
  await findProviderOnHome(customer.page, "languages", provider.fullName, steps);
  const bookingId = await requestOnlineLessonFromTutor(
    customer.page,
    provider.fullName,
    customer.childName,
    "تعلم لغات",
    steps,
  );
  await completeOnlineCardLesson(browser, provider, customer, bookingId, steps);
  await customer.context.close();
});

test("wj-05b music at home", async ({ browser }) => {
  const steps = new JourneySteps("wj-05b-music-inhome");
  const provider = await providerSignUpApplyTeacher(browser, "wj05b", steps, {
    serviceSlug: "music-lessons",
    mode: "in_person",
  });
  await adminApprove(browser, provider.account, provider.providerId, steps);
  await providerSetAllWorkingHours(browser, provider.account, steps);
  const customer = await customerSignUpWithProfile(browser, "wj05bc", steps);
  const card = await findProviderOnHome(customer.page, "music", provider.fullName, steps);
  await card.click();
  await steps.snap(customer.page, "music-provider-profile");
  await customer.context.close();
});
