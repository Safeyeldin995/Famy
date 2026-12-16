/**
 * Journey (c): the admin requests changes on one provider (the provider sees
 * the reason, edits and resubmits) and rejects another (the provider sees the
 * rejection reason).
 */
import {
  test, expect, db, openAs, newProviderAccount, openAsProvider, submitInHomeAndTeachingApplication, snap, jpegFile,
} from "./fixtures";

test("c1. admin requests changes; provider sees the reason, edits and resubmits", async ({ browser }) => {
  test.setTimeout(180_000);
  const account = await newProviderAccount("c1");
  const app = await submitInHomeAndTeachingApplication(account);
  const reason = `صورة البطاقة غير واضحة ${Date.now() % 10_000}`;

  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${app.providerId}`);
  await expect(admin.page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  await admin.page.getByRole("button", { name: "طلب تعديل" }).first().click();
  await admin.page.getByRole("textbox").last().fill(reason);
  await admin.page.getByRole("button", { name: "تأكيد" }).last().click();
  await expect(admin.page.getByText(/حالة|يحتاج|تعديل/).first()).toBeVisible();
  await snap(admin.page, "c1-admin-requested-changes");
  await admin.context.close();

  const provider = await openAsProvider(browser, account);
  await provider.page.goto("/pro");
  await expect(provider.page.getByText(/يحتاج إلى تعديل|تعديل/).first()).toBeVisible({ timeout: 30_000 });
  await expect(provider.page.getByText(reason)).toBeVisible();
  await snap(provider.page, "c1-provider-sees-reason");

  // Edit and resubmit through the real wizard.
  // The admin asked about the photo, so the provider opens step 1 (the link the home screen uses).
  await provider.page.goto("/pro/apply?step=1");
  await expect(provider.page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
  // The edit: replace the profile photo the admin asked about.
  await provider.page.locator("#apply-photo input[type=file]").setInputFiles(jpegFile("photo-new.jpg"));
  for (let i = 0; i < 3; i += 1) {
    const submit = provider.page.getByRole("button", { name: "أرسل الطلب" });
    if (await submit.isVisible().catch(() => false)) break;
    await provider.page.getByRole("button", { name: "التالي" }).click();
    await provider.page.waitForTimeout(1500);
  }
  const agree = provider.page.locator("label:has(input[type=checkbox])").last();
  if (!(await agree.locator("input").isChecked())) await provider.page.getByText("تأكيد صحة البيانات").click();
  await provider.page.getByRole("button", { name: "أرسل الطلب" }).click();
  await expect(provider.page.getByText(/نراجع طلبك|قيد المراجعة/).first()).toBeVisible({ timeout: 30_000 });
  await snap(provider.page, "c1-provider-resubmitted");
  const { data } = await db.from("providers").select("onboarding_status").eq("id", app.providerId).single();
  expect(data?.onboarding_status).toMatch(/SUBMITTED|UNDER_REVIEW/);
  await provider.context.close();
});

test("c2. admin rejects; provider sees the rejection reason", async ({ browser }) => {
  test.setTimeout(180_000);
  const account = await newProviderAccount("c2");
  const app = await submitInHomeAndTeachingApplication(account);
  const reason = `لا تنطبق الشروط حاليا ${Date.now() % 10_000}`;

  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${app.providerId}`);
  await expect(admin.page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  await admin.page.getByRole("button", { name: "رفض الطلب" }).first().click();
  await admin.page.getByRole("textbox").last().fill(reason);
  await admin.page.getByRole("button", { name: "تأكيد" }).last().click();
  await expect(admin.page.getByText("غير مقبول").or(admin.page.getByText("مرفوض")).first()).toBeVisible({ timeout: 30_000 });
  await snap(admin.page, "c2-admin-rejected");
  await admin.context.close();

  const provider = await openAsProvider(browser, account);
  await provider.page.goto("/pro");
  await expect(provider.page.getByText("لم نقبل طلبك")).toBeVisible({ timeout: 30_000 });
  await expect(provider.page.getByText(reason)).toBeVisible();
  await snap(provider.page, "c2-provider-sees-rejection");
  await provider.context.close();
});
