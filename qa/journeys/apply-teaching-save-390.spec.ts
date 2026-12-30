/**
 * Apply wizard: saving a subject at 390×844 must not hit the form «التالي» bar (#1073 review).
 */
import { test, expect } from "./fixtures";

test("apply teaching save button is above the next bar at 390px", async ({ browser }) => {
  test.setTimeout(180_000);
  const { context, page } = await (
    await import("./fixtures")
  ).openAs(browser, "applicant", { width: 390, height: 844 });
  await page.goto("/pro/apply?step=2");
  const save = page.getByTestId("apply-teaching-save");
  const next = page.getByRole("button", { name: /التالي|Next/ });
  if ((await save.count()) === 0) {
    await context.close();
    test.skip();
    return;
  }
  await expect(save).toBeVisible({ timeout: 60_000 });
  const saveBox = await save.boundingBox();
  const nextBox = await next.boundingBox();
  expect(saveBox).toBeTruthy();
  expect(nextBox).toBeTruthy();
  expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(nextBox!.y);
  await save.click({ trial: true });
  await context.close();
});