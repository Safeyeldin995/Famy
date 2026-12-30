/**
 * Admin day, providers: every decision the admin takes on a provider, run for
 * real on the seeded local stack. For each one: the confirm text, what the admin
 * sees next, and that the list, its tab counts and the sidebar badge follow
 * without a reload (the page is not reloaded after any decision).
 */
import {
  test,
  expect,
  db,
  openAs,
  newProviderAccount,
  submitInHomeAndTeachingApplication,
  acceptAllItems,
  snap,
  type ProviderAccount,
} from "./fixtures";
import type { Page } from "@playwright/test";

/** The «طلبات الانضمام» count in the sidebar (no badge means zero). */
async function joinBadge(page: Page) {
  const badge = page
    .locator("aside")
    .getByRole("link", { name: /^طلبات الانضمام/ })
    .locator("[data-admin-badge]");
  const [text] = await badge.allInnerTexts();
  return text ? Number(text.replace(/\D/g, "")) : 0;
}

async function tabCount(page: Page, label: string) {
  const tab = page.getByRole("button", { name: new RegExp(`^${label}\\s*[\\d,]+$`) });
  await expect(tab).toBeVisible({ timeout: 30_000 });
  return Number((await tab.innerText()).replace(/\D/g, ""));
}

const tab = (page: Page, label: string) =>
  page.getByRole("button", { name: new RegExp(`^${label}\\s*[\\d,]*$`) });

const row = (page: Page, account: ProviderAccount) =>
  page.locator("table tbody tr").filter({ hasText: account.fullName });

async function search(page: Page, account: ProviderAccount) {
  await page.getByPlaceholder("ابحث بالاسم أو الهاتف أو المدينة…").fill(account.fullName);
}

/** Open the list, note the counts, then submit a new application and open it from the list. */
async function openNewApplication(browser: Parameters<typeof openAs>[0], label: string) {
  const admin = await openAs(browser, "admin");
  const page = admin.page;
  await page.goto("/admin/providers");
  const pendingBefore = await tabCount(page, "بانتظار التحقق");
  await page.waitForLoadState("networkidle");
  const badgeBefore = await joinBadge(page);

  const account = await newProviderAccount(label);
  const app = await submitInHomeAndTeachingApplication(account);
  await page.reload();
  await expect
    .poll(() => tabCount(page, "بانتظار التحقق"), { timeout: 30_000 })
    .toBe(pendingBefore + 1);
  await expect.poll(() => joinBadge(page), { timeout: 30_000 }).toBeGreaterThan(badgeBefore);
  const badgeSubmitted = await joinBadge(page);
  await search(page, account);
  await expect(row(page, account)).toHaveCount(1, { timeout: 30_000 });
  await row(page, account).getByRole("link", { name: "مراجعة الطلب" }).click();
  await expect(page.getByRole("heading", { level: 1, name: account.fullName })).toBeVisible({
    timeout: 30_000,
  });
  return { admin, page, account, app, pendingBefore, badgeBefore, badgeSubmitted };
}

const backToList = (page: Page, label = "مقدمو الخدمة") =>
  page.getByRole("main").getByRole("link", { name: label, exact: true }).click();

async function status(providerId: string) {
  const { data, error } = await db
    .from("providers")
    .select("onboarding_status")
    .eq("id", providerId)
    .single();
  if (error) throw error;
  return data.onboarding_status as string;
}

test("approve a full application, then suspend and unsuspend the provider", async ({ browser }) => {
  test.setTimeout(240_000);
  const { admin, page, account, app, pendingBefore, badgeBefore } = await openNewApplication(
    browser,
    "day-ok",
  );
  await snap(page, "day-providers-review");

  const approve = page.getByRole("button", { name: "اعتماد الطلب" });
  await expect(approve).toBeDisabled();
  await acceptAllItems(page);
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await snap(page, "day-providers-review-accepted");
  await approve.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`اعتماد طلب ${account.fullName}؟`);
  await expect(dialog).toContainText(
    "سنوافق على الطلب ونرسل إشعارا يوضح إن كان بإمكان العملاء الحجز فورا أو ما الخطوات المتبقية، مع ذكر الخدمات والمواد المعتمدة",
  );
  await dialog.getByRole("button", { name: "اعتماد الطلب" }).click();
  await expect(page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد")).toBeVisible({
    timeout: 30_000,
  });
  await expect(approve).toHaveCount(0, { timeout: 30_000 });
  expect(await status(app.providerId)).toBe("APPROVED");
  const { data: profile } = await db
    .from("providers")
    .select("profile_id")
    .eq("id", app.providerId)
    .single();
  const { data: notice } = await db
    .from("notifications")
    .select("body_ar, payload")
    .eq("user_id", profile!.profile_id)
    .eq("type", "provider_onboarding_approved")
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  expect(notice?.body_ar ?? "").not.toContain("يمكن للعملاء حجزك الآن");
  expect((notice?.payload as { customer_visible?: string })?.customer_visible).toBe("false");

  await backToList(page);
  await expect
    .poll(() => tabCount(page, "بانتظار التحقق"), { timeout: 30_000 })
    .toBe(pendingBefore);
  await expect.poll(() => joinBadge(page), { timeout: 30_000 }).toBe(badgeBefore);
  await search(page, account);
  await expect(row(page, account)).toHaveCount(0, { timeout: 30_000 });
  await tab(page, "موثق").click();
  await expect(row(page, account)).toHaveCount(1, { timeout: 30_000 });

  // Clicking anywhere on the row opens the provider, as before.
  await row(page, account).locator("td").nth(2).click();
  await expect(page.getByRole("heading", { level: 1, name: account.fullName })).toBeVisible({
    timeout: 30_000,
  });
  await backToList(page);
  await tab(page, "موثق").click();
  await search(page, account);
  await expect(row(page, account)).toHaveCount(1, { timeout: 30_000 });

  // Suspend from the row.
  const suspendedBefore = await tabCount(page, "موقوف");
  await row(page, account).getByRole("button", { name: "إيقاف", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("إيقاف مقدم الخدمة؟");
  await expect(page.getByRole("dialog")).toContainText("سيتم إخفاء مقدم الخدمة عن العملاء فورا");
  await page.getByRole("dialog").getByRole("textbox").fill("شكوى تحتاج مراجعة");
  await page.getByRole("dialog").getByRole("button", { name: "تأكيد" }).click();
  await expect(page.getByText("تم إيقاف الحساب")).toBeVisible({ timeout: 30_000 });
  await expect(row(page, account)).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => tabCount(page, "موقوف"), { timeout: 30_000 }).toBe(suspendedBefore + 1);
  await tab(page, "موقوف").click();
  await expect(row(page, account).getByText("موقوف", { exact: false }).first()).toBeVisible({
    timeout: 30_000,
  });
  await snap(page, "day-providers-suspended-list");

  // Unsuspend from the row.
  await row(page, account).getByRole("button", { name: "إلغاء الإيقاف" }).click();
  await expect(page.getByRole("dialog")).toContainText("إلغاء إيقاف مقدم الخدمة؟");
  await expect(page.getByRole("dialog")).toContainText(
    "سيظهر مقدم الخدمة للعملاء ويمكن حجزه مجددا",
  );
  await page.getByRole("dialog").getByRole("button", { name: "إلغاء إيقاف مقدم الخدمة" }).click();
  await expect(page.getByText("تمت إعادة تفعيل الحساب")).toBeVisible({ timeout: 30_000 });
  await expect(row(page, account)).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => tabCount(page, "موقوف"), { timeout: 30_000 }).toBe(suspendedBefore);
  expect(await status(app.providerId)).toBe("APPROVED");

  // The same two actions from the provider page.
  await tab(page, "موثق").click();
  await row(page, account).getByRole("link", { name: account.fullName }).click();
  await page.getByRole("button", { name: "إيقاف مقدم الخدمة", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("مراجعة إضافية");
  await page.getByRole("dialog").getByRole("button", { name: "تأكيد" }).click();
  await expect(page.locator("main header").getByText("موقوف", { exact: false })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "إلغاء إيقاف مقدم الخدمة", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "إلغاء إيقاف مقدم الخدمة" }).click();
  await expect(page.getByRole("button", { name: "إيقاف مقدم الخدمة", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await admin.context.close();
});

test("approval notification when the provider is bookable in search", async ({ browser }) => {
  test.setTimeout(240_000);
  const admin = await openAs(browser, "admin");
  const page = admin.page;
  const account = await newProviderAccount("day-bookable");
  const app = await submitInHomeAndTeachingApplication(account);
  await db.from("availability_rules").insert(
    Array.from({ length: 7 }, (_, weekday) => ({
      provider_id: app.providerId,
      weekday,
      start_time: "08:00",
      end_time: "20:00",
    })),
  );
  await page.goto(`/admin/providers/${app.providerId}`);
  await expect(page.getByRole("heading", { level: 1, name: account.fullName })).toBeVisible({
    timeout: 30_000,
  });
  await acceptAllItems(page);
  const approve = page.getByRole("button", { name: "اعتماد الطلب" });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await page.getByRole("dialog").getByRole("button", { name: "اعتماد الطلب" }).click();
  await expect(page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد")).toBeVisible({
    timeout: 30_000,
  });
  const { data: profile } = await db
    .from("providers")
    .select("profile_id")
    .eq("id", app.providerId)
    .single();
  const { data: notice } = await db
    .from("notifications")
    .select("body_ar, payload")
    .eq("user_id", profile!.profile_id)
    .eq("type", "provider_onboarding_approved")
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  expect(notice?.body_ar ?? "").toContain("يمكن للعملاء حجزك الآن");
  expect((notice?.payload as { customer_visible?: string })?.customer_visible).toBe("true");
  await admin.context.close();
});

test("reject one item and request changes", async ({ browser }) => {
  test.setTimeout(240_000);
  const { admin, page, account, app, pendingBefore, badgeSubmitted } = await openNewApplication(
    browser,
    "day-changes",
  );
  const back = page.getByTestId("review-item").filter({ hasText: "بطاقة الهوية (الظهر)" });
  await back.getByRole("button", { name: "رفض", exact: true }).click();
  await back.getByLabel("السبب (مطلوب)").fill("الصورة غير واضحة");
  await back.getByRole("button", { name: "تأكيد" }).click();
  await expect(back.getByRole("button", { name: "رفض", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 30_000 },
  );
  const decision = page.getByRole("complementary", { name: "القرار" });
  await expect(decision.getByText("1 مرفوض")).toBeVisible();
  await expect(decision.getByRole("button", { name: "اعتماد الطلب" })).toBeDisabled();
  await snap(page, "day-providers-item-rejected");

  await decision.getByRole("button", { name: "اطلب تعديل بطاقة الهوية (الظهر)" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`طلب تعديل من ${account.fullName}`);
  await expect(dialog).toContainText("بطاقة الهوية (الظهر): الصورة غير واضحة");
  await dialog.getByRole("button", { name: "إرسال طلب التعديل" }).click();
  await expect(page.getByText("تم إرسال طلب التعديل")).toBeVisible({ timeout: 30_000 });
  await expect(
    page.locator("main header").getByText("تعديلات مطلوبة", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(decision.getByRole("button", { name: "اعتماد الطلب" })).toHaveCount(0);
  expect(await status(app.providerId)).toBe("NEEDS_CHANGES");
  const { data } = await db
    .from("providers")
    .select("review_reason_code, review_reason_public")
    .eq("id", app.providerId)
    .single();
  expect(data).toEqual({
    review_reason_code: "identity_documents",
    review_reason_public: "بطاقة الهوية (الظهر): الصورة غير واضحة",
  });

  await backToList(page);
  await expect.poll(() => joinBadge(page), { timeout: 30_000 }).toBeLessThan(badgeSubmitted);
  await tab(page, "الكل").click();
  await search(page, account);
  await expect(row(page, account).getByText("تعديلات مطلوبة")).toBeVisible({ timeout: 30_000 });
  await tab(page, "بانتظار التحقق").click();
  await expect
    .poll(() => tabCount(page, "بانتظار التحقق"), { timeout: 30_000 })
    .toBeLessThanOrEqual(pendingBefore + 1);
  await admin.context.close();
});

test("reject an application", async ({ browser }) => {
  test.setTimeout(240_000);
  const { admin, page, account, app, badgeSubmitted } = await openNewApplication(
    browser,
    "day-reject",
  );
  await page.getByRole("button", { name: "رفض الطلب نهائيا" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("رفض الطلب نهائيا");
  await expect(dialog).toContainText("سيتم رفض الطلب بالكامل، اكتب سببا واضحا يظهر لمقدم الخدمة");
  await dialog.getByRole("textbox").fill("لا تنطبق الشروط حاليا");
  await dialog.getByRole("button", { name: "تأكيد" }).click();
  // Wait for the success toast itself: the sheet's own text «سيتم رفض الطلب بالكامل…»
  // contains «تم رفض الطلب», and while the sheet is open the page behind it is hidden
  // from the accessibility tree, so neither proves the rejection was saved.
  await expect(
    page.locator("[data-sonner-toast]").getByText("تم رفض الطلب", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator("main header").getByText("غير مقبول", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("button", { name: "اعتماد الطلب" })).toHaveCount(0, {
    timeout: 30_000,
  });
  expect(await status(app.providerId)).toBe("REJECTED");

  await backToList(page);
  await expect.poll(() => joinBadge(page), { timeout: 30_000 }).toBeLessThan(badgeSubmitted);
  await tab(page, "الكل").click();
  await search(page, account);
  await expect(
    row(page, account).getByText("مرفوض").or(row(page, account).getByText("غير مقبول")),
  ).toBeVisible({ timeout: 30_000 });
  await snap(page, "day-providers-rejected-list");
  await admin.context.close();
});
