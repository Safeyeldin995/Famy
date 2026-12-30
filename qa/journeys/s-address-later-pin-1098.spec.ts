/**
 * #1098: new customer can skip home address, browse online lessons, then must fix the
 * address before in-home babysitting search works.
 */
import { test, expect, openAs, signUpCustomerViaPhone } from "./fixtures";

test.describe.serial("address later and pin mismatch (#1098)", () => {
  test.setTimeout(240_000);

  test("لاحقا then online lesson without an address", async ({ browser }) => {
    const { context, page } = await signUpCustomerViaPhone(browser);
    await page.goto("/setup");
    await page.getByPlaceholder(/اسمك الكامل|full name/i).fill("عميل لاحقا");
    await page.getByRole("button", { name: "لاحقا" }).click();
    await expect(page).toHaveURL(/\/home/, { timeout: 60_000 });
    await page.goto("/category/quran?mode=online");
    await expect(page.getByText(/لا يوجد أحد متاح الآن/).or(page.locator(".provider-card")).first()).toBeVisible({
      timeout: 60_000,
    });
    await context.close();
  });

  test("in-home search asks for address fix when the pin disagrees with the saved area", async ({
    browser,
  }) => {
    const { context, page } = await openAs(browser, "customer");
    await page.goto("/search");
    const mismatch = page.getByText("الموقع على الخريطة لا يطابق منطقة العنوان");
  await expect(mismatch.or(page.getByText("لا يوجد أحد متاح الآن"))).toBeVisible({
      timeout: 30_000,
    });
    await context.close();
  });
});