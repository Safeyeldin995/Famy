import { test, expect } from "@playwright/test";

test.describe("OAuth and email buttons respect flags (default off)", () => {
  test("login hides Apple, Facebook and email when env flags are unset", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByTestId("auth-google")).toHaveCount(0);
    await expect(page.getByTestId("auth-apple")).toHaveCount(0);
    await expect(page.getByTestId("auth-facebook")).toHaveCount(0);
    await expect(page.getByTestId("auth-email")).toHaveCount(0);
  });
});