/**
 * At 390×844 the apply wizard must expose inline «حفظ» for teaching (not hidden under «التالي»).
 * Creates a fresh tutor, exercises empty / filled / unsaved-next / saved states, then reload persistence.
 */
import { test, expect, snap, signUpProviderViaPhone, jpegFile } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 } });

async function teacherStep1(page: import("@playwright/test").Page, fullName: string) {
  await page.goto("/pro/apply");
  await expect(page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("الاسم كما في البطاقة").fill(fullName);
  await page.locator("#apply-birth-date").fill("1990-05-01");
  await page.getByRole("button", { name: "المحافظة" }).click();
  await page
    .getByRole("option", { name: "القاهرة" })
    .or(page.getByRole("button", { name: "القاهرة" }))
    .first()
    .click();
  await page.locator("#apply-photo input[type=file]").setInputFiles(jpegFile("photo.jpg"));
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
}

async function selectOnlineQuranTeacher(page: import("@playwright/test").Page) {
  await page.getByRole("radio", { name: "مدرس خصوصي" }).click();
  await page.getByRole("button", { name: "أونلاين فقط" }).click();
  const quran = page
    .locator("#apply-services")
    .getByRole("checkbox", { name: /تحفيظ|قرآن/ })
    .first();
  await expect(quran).toBeVisible({ timeout: 30_000 });
  await quran.click();
  await expect(quran).toHaveAttribute("aria-checked", "true");
}

async function fillQuranSubjectDraft(page: import("@playwright/test").Page) {
  const teaching = page.locator("#apply-teaching");
  await teaching.locator(".apply-list").getByRole("button").first().click();
  await teaching.getByRole("group", { name: "المادة" }).getByRole("button").first().click();
  await page.getByRole("button", { name: "المستوى" }).click();
  const sheet = page.locator(".apply-sheet");
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await sheet.locator("label.apply-option").nth(1).click();
  await sheet.getByRole("button", { name: "تم" }).click();
  await expect(sheet).toBeHidden({ timeout: 15_000 });

  const stepper = teaching.locator(".apply-stepper");
  await expect(stepper).toBeVisible({ timeout: 30_000 });
  await stepper.getByRole("button", { name: "اختر السعر" }).click();
  const priceSheet = page.locator(".apply-sheet").last();
  await expect(priceSheet).toBeVisible({ timeout: 15_000 });
  await priceSheet.locator(".apply-option", { hasText: "400" }).first().click();
  await expect(priceSheet).toBeHidden({ timeout: 15_000 });
}

test("tutor saves a subject on step 2 with the inline save button", async ({ browser }) => {
  test.setTimeout(180_000);
  const { context, page } = await signUpProviderViaPhone(browser);

  await teacherStep1(page, "محفظة تجربة 390");
  await selectOnlineQuranTeacher(page);

  const saveTeaching = page.getByTestId("apply-teaching-save");
  await expect(saveTeaching).toBeVisible({ timeout: 30_000 });
  await snap(page, "apply-teaching-390-empty");

  await fillQuranSubjectDraft(page);
  await snap(page, "apply-teaching-390-filled");

  const nextBox = await page.getByRole("button", { name: "التالي" }).boundingBox();
  const saveBox = await saveTeaching.boundingBox();
  expect(saveBox && nextBox).toBeTruthy();
  expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(nextBox!.y + 2);

  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "احفظ المادة قبل الانتقال للخطوة التالية" })).toBeVisible({
    timeout: 15_000,
  });
  await snap(page, "apply-teaching-390-next-error");

  await saveTeaching.click();
  const savedRow = page.locator("#apply-teaching ul li").first();
  await expect(savedRow).toBeVisible({ timeout: 30_000 });
  await expect(savedRow).toContainText("400");
  await expect(savedRow).toContainText("ج.م / الحصة");
  await snap(page, "apply-teaching-390-saved");

  await page.reload();
  await expect(page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#apply-teaching ul li").first()).toContainText("400");
  await expect(page.locator("#apply-teaching ul li").first()).toContainText("ج.م / الحصة");

  await context.close();
});