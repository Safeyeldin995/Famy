/**
 * Issue 1071: caregiver gender is chosen on search, not at booking.
 * Needs emulator-seed (qa/local-ci/emulator-seed.mjs) for the licensed nurse fixture.
 */
import { test, expect, db, seed, serviceBySlug } from "./fixtures";
import { openAsCustomer } from "./payments-helpers";
import { newInHomeCustomer } from "./inhome-helpers";

const emulator = (seed as { emulator?: { providers: { nurse: string } } }).emulator;

test("r3. elder-care search sends gender preference; booking has no gender question", async ({
  browser,
}) => {
  test.skip(!emulator?.providers?.nurse, "run node qa/local-ci/emulator-seed.mjs first");
  test.setTimeout(180_000);
  const nurseId = emulator!.providers.nurse;
  const service = await serviceBySlug("elderly-companionship");
  const customer = await newInHomeCustomer("rgender");
  const { page, context } = await openAsCustomer(browser, customer);
  await page.goto("/category/elderly-care");
  await expect(page.getByTestId("elder-caregiver-gender")).toBeVisible({ timeout: 30_000 });

  const searchResp = page.waitForResponse(
    (r) =>
      r.url().includes("search_marketplace_providers") &&
      r.request().method() === "POST" &&
      (r.request().postData() ?? "").includes(service.id),
  );
  await page.getByTestId("elder-caregiver-gender").getByRole("button", { name: "أنثى" }).click();
  const body = (await (await searchResp).request().postData()) ?? "";
  expect(body).toMatch(/p_caregiver_gender_preference/);
  expect(body).toMatch(/female/);

  await page.goto(`/book/${nurseId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  await page.locator(".booking-times button:enabled").first().click();
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
  await expect(page.locator("#elder-care-details").getByText(/جنس مقدم الرعاية/)).toHaveCount(0);

  const { data: nurse } = await db
    .from("provider_onboarding_details")
    .select("gender")
    .eq("provider_id", nurseId)
    .maybeSingle();
  expect(nurse?.gender).toBe("female");

  await context.close();
});
