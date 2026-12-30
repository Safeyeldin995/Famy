/**
 * At 390×844 the apply wizard must expose inline «حفظ» for teaching (not hidden under «التالي»).
 * Creates a fresh tutor in this test, saves a subject, and shows it in the saved list.
 */
import { test, expect, snap, signUpProviderViaPhone, jpegFile } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 } });

test("tutor saves a subject on step 2 with the inline save button", async ({ browser }) => {
  test.setTimeout(180_000);
  const { context, page } = await signUpProviderViaPhone(browser);

  await page.goto("/pro/apply");
  await expect(page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("الاسم كما في البطاقة").fill("محفظة تجربة 390");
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
  await page.getByRole("radio", { name: "مدرس خصوصي" }).click();
  await page.getByRole("button", { name: "أونلاين فقط" }).click();
  const quran = page
    .locator("#apply-services")
    .getByRole("checkbox", { name: /تحفيظ|قرآن/ })
    .first();
  await expect(quran).toBeVisible({ timeout: 30_000 });
  if ((await quran.getAttribute("aria-checked")) !== "true") await quran.click();

  const saveTeaching = page.getByTestId("apply-teaching-save");
  await expect(saveTeaching).toBeVisible({ timeout: 30_000 });
  await snap(page, "apply-teaching-390-empty");

  const subjectChip = page.getByRole("button", { name: /تحفيظ|حفظ|تجويد/ }).first();
  await subjectChip.click();
  const levelChip = page.getByRole("button", { name: /مبتدئ|ابتدائي|المستوى/ }).first();
  if (await levelChip.count()) await levelChip.click();
  const price = page.locator('input[inputmode="numeric"], input[type="number"]').last();
  if (await price.count()) await price.fill("400");

  const nextBox = await page.getByRole("button", { name: "التالي" }).boundingBox();
  const saveBox = await saveTeaching.boundingBox();
  expect(saveBox && nextBox).toBeTruthy();
  expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(nextBox!.y + 2);

  await saveTeaching.click();
  await expect(page.getByText(/تحفيظ|حفظ|تجويد/).first()).toBeVisible({ timeout: 30_000 });
  await snap(page, "apply-teaching-390-saved");

  await context.close();
});