import { test, expect } from "@playwright/test";

test.describe("public web surface", () => {
  test("landing renders and legacy login redirects home", async ({ page }) => {
    await page.goto("/");
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toBeVisible();
    await expect(h1).toHaveText(
      /رعاية وتعليم لأسرتك|Care and learning for your family/,
    );
    await expect(page.locator('img[src*="onboarding"]')).toHaveCount(0);
    await page
      .getByRole("link", { name: /احجز حصة أونلاين|Book an online lesson/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/online$/);
    await page.goto("/login");
    await expect(page).toHaveURL(/\/$/);
  });

  test("staff sign-in page renders", async ({ page }) => {
    await page.goto("/staff");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("admin without session redirects to staff", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/staff$/);
  });
});
