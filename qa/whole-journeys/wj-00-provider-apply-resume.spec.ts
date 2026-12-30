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
    await signupPage.goto("/pro/apply");
    await expect(signupPage.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 45_000 });
    await signupPage.getByLabel("الاسم كما في البطاقة").fill(partialName);
    await signupPage.goto("/pro");
    await steps.snap(signupPage, "pro-after-partial-step1");
    const resume = signupPage
      .getByRole("link", { name: "أكمل الطلب" })
      .or(signupPage.getByRole("button", { name: "أكمل الطلب" }));
    await expect(resume.first()).toBeVisible({ timeout: 30_000 });
    await steps.snap(signupPage, "pro-resume-button");
    await resume.first().click();
    await expect(signupPage.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
    await expect(signupPage.getByLabel("الاسم كما في البطاقة")).toHaveValue(partialName);
    await steps.snap(signupPage, "apply-step1-resumed");
  } finally {
    await finishWholeJourney(steps, [context]);
  }
});
