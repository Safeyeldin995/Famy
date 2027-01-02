/**
 * Provider who left apply halfway can resume from /pro via «أكمل الطلب» (#1075 harness).
 */
import { test, expect } from "./wj-fixtures";
import { JourneySteps, finishWholeJourney } from "./wj-fixtures";
import { signUpProviderViaPhone } from "../journeys/fixtures";
import { ensureProviderApplyStep1 } from "./wj-helpers";
import { recordKnownFault } from "./wj-known-faults";

test("wj-00 provider resumes apply from /pro after leaving step 1", async ({ browser }) => {
  const steps = new JourneySteps("wj-00-apply-resume");
  const { context, page } = await signUpProviderViaPhone(browser);
  const partialName = "مقدمة نصف تجربة";
  let journeyError: unknown;
  try {
    await ensureProviderApplyStep1(page, steps);
    await page.getByLabel("الاسم كما في البطاقة").fill(partialName);
    const revisit = await context.newPage();
    await revisit.goto("/pro");
    await ensureProviderApplyStep1(revisit, steps);
    await steps.snap(revisit, "pro-after-partial-step1-new-visit");
    const nameField = revisit.getByLabel("الاسم كما في البطاقة");
    await expect(nameField).toBeVisible({ timeout: 30_000 });
    const value = await nameField.inputValue();
    if (value !== partialName) {
      const picture = await steps.snap(revisit, "fault-1103-name-not-saved");
      recordKnownFault(
        steps,
        1103,
        `step 1 name not saved without pressing التالي (يحفظ طلبك تلقائيا); expected «${partialName}», got «${value}»`,
        picture,
      );
    } else {
      await steps.snap(revisit, "apply-step1-resumed");
    }
    await revisit.close();
  } catch (e) {
    journeyError = e;
  } finally {
    await finishWholeJourney(steps, [context], journeyError);
  }
});
