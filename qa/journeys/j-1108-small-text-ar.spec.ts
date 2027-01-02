/**
 * Issue #1108: Arabic copy at 390px — provider count, session price unit, countdown wording.
 */
import { test, expect, openAs, snap } from "./fixtures";
import { LOCAL_CI_EMULATOR_USERS, LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";

test.use({ locale: "ar-EG", viewport: { width: 390, height: 844 } });

async function waitForCategoryProviderListReady(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("category-delivery-mode-pending")).toHaveCount(0, {
    timeout: 20_000,
  });
  await expect(page.locator("div.h-24.animate-pulse")).toHaveCount(0, { timeout: 30_000 });
}

test("j1108-1 category shows a proper Arabic provider-count line", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page } = await openAs(browser, "customer");
  await page.goto("/category/quran");
  await waitForCategoryProviderListReady(page);
  const countLine = page.getByTestId("category-service-summary-card");
  await expect(countLine).toBeVisible();
  await expect(countLine).not.toContainText(/متاح 1 مقدم/);
  await expect(countLine).toContainText(/متاح (مقدم خدمة واحد|مقدما خدمة|\d+ مقدم)/);
  await snap(page, "j1108-1-provider-count-390");
});

test("j1108-3 tutor cards use the session price unit", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page } = await openAs(browser, "customer");
  // Seeded languages tutor is online-only; in-person mode hides the list and the summary card.
  await page.goto("/category/languages?mode=online");
  await waitForCategoryProviderListReady(page);
  const tutor = LOCAL_CI_USERS.langTutor.fullName;
  const card = page.getByRole("link", { name: new RegExp(tutor) }).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText("/ الحصة");
  await expect(card).not.toContainText("/ الساعة");
  await snap(page, "j1108-3-languages-online-390");

  await page.goto("/category/quran");
  await waitForCategoryProviderListReady(page);
  const quranCard = page
    .getByRole("link", { name: new RegExp(LOCAL_CI_EMULATOR_USERS.quranTutor.fullName) })
    .first();
  await expect(quranCard).toBeVisible({ timeout: 30_000 });
  await expect(quranCard).toContainText("/ الحصة");
  await expect(quranCard).not.toContainText("/ الساعة");
  await snap(page, "j1108-3-quran-in-person-390");
});
