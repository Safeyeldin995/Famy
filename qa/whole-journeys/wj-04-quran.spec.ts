/**
 * #1075 journey 4: Quran at home and Quran online (expected red on #1073 / #1074 until fixed).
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
test("wj-04a quran at home", async ({ browser }) => {
  const steps = new JourneySteps("wj-04a-quran-inhome");
  const provider = await providerSignUpApplyTeacher(browser, "wj04a", steps, {
    serviceSlug: "quran-lessons",
    mode: "in_person",
  });
  await adminApprove(browser, provider.account, provider.providerId, steps);
  await providerSetAllWorkingHours(browser, provider.account, steps);
  const customer = await customerSignUpWithProfile(browser, "wj04ac", steps);
  const card = await findProviderOnHome(customer.page, "quran", provider.fullName, steps);
  await card.click();
  await steps.snap(customer.page, "quran-provider-profile");
  await customer.context.close();
});

test("wj-04b quran online", async ({ browser }) => {
  const steps = new JourneySteps("wj-04b-quran-online");
  const provider = await providerSignUpApplyTeacher(browser, "wj04b", steps, {
    serviceSlug: "quran-lessons",
    mode: "online",
  });
  await adminApprove(browser, provider.account, provider.providerId, steps);
  const customer = await customerSignUpWithProfile(browser, "wj04bc", steps);
  await findProviderOnHome(customer.page, "quran", provider.fullName, steps);
  const bookingId = await requestOnlineLessonFromTutor(
    customer.page,
    provider.fullName,
    customer.childName,
    "تحفيظ قرآن وتجويد",
    steps,
  );
  await completeOnlineCardLesson(browser, provider, customer, bookingId, steps);
  await customer.context.close();
});
