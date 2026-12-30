/**
 * Provider who left apply halfway can resume from /pro via «أكمل الطلب» (#1075 harness).
 */
import { test, expect } from "./wj-fixtures";
import { JourneySteps, finishWholeJourney } from "./wj-fixtures";
import { signUpProviderViaPhone } from "../journeys/fixtures";
import { ensureProviderApplyStep1 } from "./wj-helpers";

test("wj-00 provider resumes apply from /pro after leaving step 1", async ({ browser }) => {
  const steps = new JourneySteps("wj-00-apply-resume");
  const { context, page } = await signUpProviderViaPhone(browser);
  const partialName = "مقدمة نصف تجربة";
  try {
    await ensureProviderApplyStep1(page, steps);
    await page.getByLabel("الاسم كما في البطاقة").fill(partialName);
    await page.goto("/pro");
    await steps.snap(page, "pro-after-partial-step1");
    const resume = page
      .getByRole("link", { name: "أكمل الطلب" })
      .or(page.getByRole("button", { name: "أكمل الطلب" }));
    await expect(resume.first()).toBeVisible({ timeout: 30_000 });
    await steps.snap(page, "pro-resume-button");
    await resume.first().click();
    await expect(page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel("الاسم كما في البطاقة")).toHaveValue(partialName);
    await steps.snap(page, "apply-step1-resumed");
  } finally {
    await finishWholeJourney(steps, [context]);
  }
});
