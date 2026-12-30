/**
 * Provider who left apply halfway can resume from /pro via «أكمل الطلب» (#1075 harness).
 */
import { test, expect } from "./wj-fixtures";
import { JourneySteps, finishWholeJourney } from "./wj-fixtures";
import { signUpProviderViaPhone } from "../journeys/fixtures";

test("wj-00 provider resumes apply from /pro after leaving step 1", async ({ browser }) => {
  const steps = new JourneySteps("wj-00-apply-resume");
  const { context } = await signUpProviderViaPhone(browser);
  const partialName = "مقدمة نصف تجربة";
  const signupPage = context.pages()[0] ?? (await context.newPage());
  try {
    const step1 = signupPage.getByText("الخطوة 1 من 3");
    const apply = signupPage
      .getByRole("link", { name: "أكمل الطلب" })
      .or(signupPage.getByRole("button", { name: "أكمل الطلب" }));
    await expect(step1.or(apply).first()).toBeVisible({ timeout: 45_000 });
    if (await apply.first().isVisible()) {
      await apply.first().click();
      await expect(step1).toBeVisible({ timeout: 30_000 });
    }
    await signupPage.getByLabel("الاسم كما في البطاقة").fill(partialName);
    const revisit = await context.newPage();
    await revisit.goto("/pro");
    await steps.snap(revisit, "pro-after-partial-step1-new-visit");
    const revisitStep1 = revisit.getByText("الخطوة 1 من 3");
    const resume = revisit
      .getByRole("link", { name: "أكمل الطلب" })
      .or(revisit.getByRole("button", { name: "أكمل الطلب" }));
    await expect(revisitStep1.or(resume).first()).toBeVisible({ timeout: 30_000 });
    if (!(await revisitStep1.isVisible())) {
      await steps.snap(revisit, "pro-resume-button");
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (await revisitStep1.isVisible()) break;
        const btn = resume.first();
        if (await btn.isVisible()) await btn.click({ timeout: 15_000 });
        if (await revisitStep1.isVisible({ timeout: 5_000 }).catch(() => false)) break;
      }
    }
    await expect(revisitStep1).toBeVisible({ timeout: 30_000 });
    await expect(revisit.getByLabel("الاسم كما في البطاقة")).toHaveValue(partialName);
    await steps.snap(revisit, "apply-step1-resumed");
    await revisit.close();
  } finally {
    await finishWholeJourney(steps, [context]);
  }
});
