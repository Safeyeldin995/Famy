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
  // Saved experience details that a later partial save (the wizard's babysitting step) must keep.
  const saved = await account.client.rpc("provider_save_onboarding_section", {
    p_section: "experience",
    p_payload: { previous_work: "رعاية أطفال الجيران ثلاث سنوات", languages: ["ar", "en"] },
  });
  expect(saved.error).toBeNull();

  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${app.providerId}`);
  await expect(admin.page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  // Reject the one item that needs a change, then send it with «اطلب تعديل».
  const photo = admin.page.getByTestId("review-item").filter({ hasText: "صورة الملف الشخصي" });
  await photo.getByRole("button", { name: "رفض", exact: true }).click();
  await photo.getByLabel("السبب (مطلوب)").fill(reason);
  await photo.getByRole("button", { name: "تأكيد" }).click();
  await expect(photo.getByRole("button", { name: "رفض", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(admin.page.getByRole("button", { name: "اعتماد الطلب" })).toBeDisabled();
  await admin.page.getByRole("button", { name: "اطلب تعديل صورة الملف الشخصي" }).click();
  await expect(admin.page.getByRole("dialog")).toContainText(`صورة الملف الشخصي: ${reason}`);
  await admin.page.getByRole("dialog").getByRole("button", { name: "إرسال طلب التعديل" }).click();
  await expect(admin.page.locator("header").getByText("تعديلات مطلوبة", { exact: true })).toBeVisible({ timeout: 30_000 });
  await snap(admin.page, "c1-admin-requested-changes");
  await admin.context.close();

  const provider = await openAsProvider(browser, account);
  await provider.page.goto("/pro");
  await expect(provider.page.getByText("يطلب منك فريق فامي تعديلا", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(provider.page.getByText(reason)).toBeVisible();
  await snap(provider.page, "c1-provider-sees-reason");

  // Edit and resubmit through the real wizard.
  // The admin asked about the photo, so the provider opens step 1 (the link the home screen uses).
  await provider.page.goto("/pro/apply?step=1");
  await expect(provider.page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
  // The edit: replace the profile photo the admin asked about.
  await provider.page.locator("#apply-photo input[type=file]").setInputFiles(jpegFile("photo-new.jpg"));
  // A cleared birth date is saved as cleared: the server reports it and Next stays on step 1.
  const birthDate = provider.page.locator("#apply-birth-date");
  const savedBirthDate = (await birthDate.inputValue()) || "1990-05-01";
  await birthDate.fill("");
  await provider.page.getByRole("button", { name: "التالي" }).click();
  await expect(
    provider.page.getByTestId("apply-missing").getByText("أضف تاريخ الميلاد في البيانات الشخصية"),
  ).toBeVisible({ timeout: 30_000 });
  await expect(provider.page.getByText("الخطوة 1 من 3")).toBeVisible();
  await birthDate.fill(savedBirthDate);
  await provider.page.getByRole("button", { name: "التالي" }).click();
  await expect(provider.page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
  await provider.page.getByRole("button", { name: "التالي" }).click();
  await expect(provider.page.getByText("الخطوة 3 من 3")).toBeVisible({ timeout: 30_000 });
  const agree = provider.page.locator("label:has(input[type=checkbox])").last();
  if (!(await agree.locator("input").isChecked())) await provider.page.getByText("تأكيد صحة البيانات").click();
  await provider.page.getByRole("button", { name: "أرسل الطلب" }).click();
  await expect(provider.page.getByText(/نراجع طلبك|قيد المراجعة/).first()).toBeVisible({ timeout: 30_000 });
  await snap(provider.page, "c1-provider-resubmitted");
  const { data } = await db.from("providers").select("onboarding_status").eq("id", app.providerId).single();
  expect(data?.onboarding_status).toMatch(/SUBMITTED|UNDER_REVIEW/);
  // The resubmit (which saves the babysitting details again) kept the other experience fields.
  const { data: details } = await db
    .from("provider_onboarding_details")
    .select("previous_work")
    .eq("provider_id", app.providerId)
    .single();
  expect(details?.previous_work).toBe("رعاية أطفال الجيران ثلاث سنوات");
  const { data: langs } = await db.from("providers").select("languages").eq("id", app.providerId).single();
  expect(langs?.languages).toEqual(["ar", "en"]);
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
  await admin.page.getByRole("button", { name: "رفض الطلب نهائيا" }).click();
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
