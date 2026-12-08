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

  test("Arabic marketing headings use Noto Kufi Arabic", async ({ page }) => {
    await page.goto("/");
    const howHeading = page.getByRole("heading", {
      level: 2,
      name: "كيف تعمل فامي؟",
    });
    await howHeading.scrollIntoViewIfNeeded();
    const styles = await howHeading.evaluate((el) => {
      const computed = getComputedStyle(el);
      return {
        fontFamily: computed.fontFamily,
        fontWeight: computed.fontWeight,
      };
    });
    expect(styles.fontFamily).toMatch(/Noto Kufi Arabic/i);
    expect(styles.fontWeight).toBe("700");
  });

  test("Arabic hero H1 uses at most three lines at 360px and 1440px", async ({ page }) => {
    for (const width of [360, 1440] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const h1 = page.getByRole("heading", { level: 1 }).first();
      await expect(h1).toBeVisible();
      const lineCount = await h1.evaluate((el) => {
        const style = getComputedStyle(el);
        const lineHeight = parseFloat(style.lineHeight);
        if (!Number.isFinite(lineHeight) || lineHeight <= 0) return 1;
        return Math.round(el.getBoundingClientRect().height / lineHeight);
      });
      expect(lineCount, `viewport width ${width}`).toBeLessThanOrEqual(3);
    }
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
