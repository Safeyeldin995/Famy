/**
 * Admin pre-launch fixes (PO decisions, December 2026).
 *
 * q1. Partial approval: the admin rejects one service and approves the
 *     application without it. The confirm names the excluded service, the
 *     provider is approved, the rejected service stays rejected and no customer
 *     can book it, and the approval notification names only what was approved.
 * q2. A rejected item does not strand the provider: rejecting items while the
 *     application is in review sends nothing yet, the page says the change
 *     request was not sent and asks before leaving, and «اطلب تعديل» moves the
 *     application to NEEDS_CHANGES with one notification naming every item. The
 *     provider sees every affected step highlighted, fixes it and resubmits.
 *     Back in review, approve-all refuses while the new ID is undecided, and the
 *     page does not ask again for the service the provider was already told
 *     about (it stays rejected after the resubmission).
 * q3. After a partial approval, a request for updated details does not
 *     highlight the service rejected before that approval.
 */
import type { Page } from "@playwright/test";
import {
  test, expect, db, openAs, newProviderAccount, openAsProvider, submitInHomeAndTeachingApplication,
  serviceBySlug, providerItems, authenticatedClient, uploadDocument, snap,
} from "./fixtures";
import { decidePendingItems } from "./admin-helpers";

/** Rejects one review item with a reason, as the admin does on the review page. */
async function rejectItem(page: Page, scope: string, name: string, reason: string) {
  const item = page.locator(scope).getByTestId("review-item").filter({ hasText: name }).first();
  await item.getByRole("button", { name: "رفض", exact: true }).click();
  await item.getByLabel("السبب (مطلوب)").fill(reason);
  await item.getByRole("button", { name: "تأكيد" }).click();
  await expect(item.getByRole("button", { name: "رفض", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 30_000 },
  );
}

/** Accepts every item that has no decision yet (rejected items keep their decision). */
async function acceptUndecided(page: Page) {
  await expect(page.locator('[data-testid="provider-review-items"][aria-busy="false"]')).toBeVisible({
    timeout: 30_000,
  });
  const undecided = page
    .getByTestId("review-item")
    .filter({ hasNot: page.getByRole("button", { name: "رفض", exact: true, pressed: true }) })
    .getByRole("button", { name: "قبول", exact: true, pressed: false });
  while ((await undecided.count()) > 0) {
    const before = await undecided.count();
    await undecided.first().click();
    await expect(undecided).toHaveCount(before - 1, { timeout: 30_000 });
  }
}

async function providerNotifications(userId: string) {
  const { data, error } = await db
    .from("notifications")
    .select("type, body_ar")
    .eq("user_id", userId)
    .order("created_at");
  expect(error).toBeNull();
  return data ?? [];
}

test("q1. admin approves an application without its rejected service; the service is never bookable", async ({ browser }) => {
  test.setTimeout(240_000);
  const account = await newProviderAccount("q1");
  const app = await submitInHomeAndTeachingApplication(account);
  const babysitting = await serviceBySlug("hourly-babysitting");
  const tutoring = await serviceBySlug("school-subject-tutoring");

  const admin = await openAs(browser, "admin");
  const page = admin.page;
  await page.goto(`/admin/provider/${app.providerId}`);
  await expect(page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });

  await rejectItem(page, "#admin-provider-services", tutoring.name_ar, "لا توجد أسعار واضحة للمواد");
  await acceptUndecided(page);
  // The rejection is not sent yet: the page says so.
  await expect(page.getByTestId("unsent-change-request")).toContainText("لم ترسل طلب التعديل بعد");

  const approve = page.getByRole("complementary", { name: "القرار" }).getByRole("button", { name: "اعتماد الطلب" });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`اعتماد طلب ${account.fullName}؟`);
  await expect(dialog.getByTestId("approve-excluded")).toHaveText(
    `سيتم اعتماد الطلب بدون: ${tutoring.name_ar}`,
  );
  await snap(page, "q1-admin-confirm-without-service");
  await dialog.getByRole("button", { name: "اعتماد الطلب" }).click();
  await expect(page.locator("header").getByText(/معتمد|مقبول|APPROVED/).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId("unsent-change-request")).toHaveCount(0);
  await admin.context.close();

  // Server: approved; the rejected service and its subject group stay rejected.
  const { data: provider } = await db
    .from("providers")
    .select("onboarding_status")
    .eq("id", app.providerId)
    .single();
  expect(provider?.onboarding_status).toBe("APPROVED");
  const items = await providerItems(app.providerId);
  const statusOf = (serviceId: string) => items.services.find((s) => s.service_id === serviceId)?.status;
  expect(statusOf(babysitting.id)).toBe("approved");
  expect(statusOf(tutoring.id)).toBe("rejected");
  expect(items.groups.map((g) => g.status)).toEqual(["rejected"]);

  // Customer: the bookable services of this provider never include the rejected one.
  const customer = authenticatedClient("customer");
  for (const mode of ["in_person", "online"]) {
    const { data, error } = await customer.rpc("marketplace_provider_bookable_services", {
      p_provider_id: app.providerId,
      p_service_mode: mode,
    });
    expect(error).toBeNull();
    const ids = ((data ?? []) as { service_id: string }[]).map((row) => row.service_id);
    expect(ids, `bookable ${mode} services`).not.toContain(tutoring.id);
  }

  // Provider: one approval notification naming the approved service only.
  const notes = await providerNotifications(account.userId);
  const approval = notes.filter((n) => n.type === "provider_onboarding_approved");
  expect(approval).toHaveLength(1);
  expect(approval[0].body_ar).toContain(babysitting.name_ar);
  expect(approval[0].body_ar).not.toContain(tutoring.name_ar);
  expect(notes.map((n) => n.type)).not.toContain("provider_service_rejected");
});

test("q2. rejected items reach the provider with «اطلب تعديل»; the provider fixes them and resubmits", async ({ browser }) => {
  test.setTimeout(240_000);
  const account = await newProviderAccount("q2");
  const app = await submitInHomeAndTeachingApplication(account);
  const tutoring = await serviceBySlug("school-subject-tutoring");

  const admin = await openAs(browser, "admin");
  const page = admin.page;
  await page.goto(`/admin/provider/${app.providerId}`);
  await expect(page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  const before = (await providerNotifications(account.userId)).length;
  await rejectItem(page, "#admin-provider-documents", "بطاقة الهوية (الظهر)", "الصورة غير واضحة");
  await rejectItem(page, "#admin-provider-services", tutoring.name_ar, "لا توجد أسعار واضحة للمواد");

  // Nothing reaches the provider yet: the application is still in review.
  expect((await providerNotifications(account.userId)).slice(before)).toEqual([]);
  await expect(page.getByTestId("unsent-change-request")).toContainText("لم ترسل طلب التعديل بعد");

  // Leaving now asks first; «البقاء في الصفحة» keeps the admin on the review.
  await page.getByRole("link", { name: "طلبات الانضمام" }).first().click();
  const leave = page.getByRole("dialog");
  await expect(leave).toContainText("مغادرة الصفحة دون إرسال طلب التعديل؟");
  await snap(page, "q2-admin-leave-prompt");
  await leave.getByRole("button", { name: "البقاء في الصفحة" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/provider/${app.providerId}`));

  // «اطلب تعديل» from the bar sends both items in one request.
  await page.getByTestId("unsent-change-request").getByRole("button", { name: "إرسال طلب التعديل" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("بطاقة الهوية (الظهر): الصورة غير واضحة");
  await expect(sheet).toContainText(`${tutoring.name_ar}: لا توجد أسعار واضحة للمواد`);
  await sheet.getByRole("button", { name: "إرسال طلب التعديل" }).click();
  await expect(page.locator("main header").getByText("تعديلات مطلوبة", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId("unsent-change-request")).toHaveCount(0);
  // Nothing left to send: leaving no longer asks.
  await page.getByRole("link", { name: "مقدمو الخدمة" }).first().click();
  await expect(page).toHaveURL(/\/admin\/providers/, { timeout: 30_000 });
  await admin.context.close();

  // Server: NEEDS_CHANGES (editable by the provider), one notification with every item.
  const { data: row } = await db
    .from("providers")
    .select("onboarding_status, review_reason_code")
    .eq("id", app.providerId)
    .single();
  expect(row).toEqual({ onboarding_status: "NEEDS_CHANGES", review_reason_code: "identity_documents" });
  const notes = (await providerNotifications(account.userId)).slice(before);
  expect(notes.map((n) => n.type)).toEqual(["provider_onboarding_needs_changes"]);
  expect(notes[0].body_ar).toContain("الصورة غير واضحة");
  expect(notes[0].body_ar).toContain("لا توجد أسعار واضحة للمواد");

  // Provider: both steps are highlighted, the ID and the services.
  const provider = await openAsProvider(browser, account);
  await provider.page.goto("/pro");
  await expect(provider.page.getByText("يطلب منك فريق فامي تعديلا", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  for (const step of ["صور البطاقة", "الخدمات والأسعار"]) {
    await expect(
      provider.page.getByRole("link").filter({ hasText: step }).filter({ hasText: "راجع هذا الجزء وأكمل البيانات الناقصة" }),
    ).toBeVisible();
  }
  await snap(provider.page, "q2-provider-highlighted-steps");
  await provider.context.close();

  // The provider can edit now: a new ID back uploads, and the application goes back to review.
  await uploadDocument(account.client, "id_card_back");
  const resubmit = await account.client.rpc("provider_submit_onboarding");
  expect(resubmit.error).toBeNull();
  const { data: after } = await db
    .from("providers")
    .select("onboarding_status")
    .eq("id", app.providerId)
    .single();
  expect(after?.onboarding_status).toMatch(/SUBMITTED|UNDER_REVIEW/);

  // The server keeps the approval rule even without the page: the new ID back is undecided.
  const direct = await authenticatedClient("admin").rpc("admin_approve_provider_application_all", {
    p_provider_id: app.providerId,
  });
  expect(direct.error?.message).toMatch(/must be accepted or rejected before approval/);

  // Back in review: the services stay as they were (the tutoring service is still
  // rejected), but the provider already heard about it, so the page does not ask again.
  const again = await openAs(browser, "admin");
  await again.page.goto(`/admin/provider/${app.providerId}`);
  await expect(again.page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  await expect(
    again.page.locator('[data-testid="provider-review-items"][aria-busy="false"]'),
  ).toBeVisible({ timeout: 30_000 });
  await expect(again.page.getByTestId("unsent-change-request")).toHaveCount(0);
  await again.page.getByRole("link", { name: "مقدمو الخدمة" }).first().click();
  await expect(again.page).toHaveURL(/\/admin\/providers/, { timeout: 30_000 });
  await again.context.close();
});

test("q3. a request for updated details after a partial approval does not flag the old rejected service", async ({ browser }) => {
  test.setTimeout(180_000);
  const account = await newProviderAccount("q3");
  const app = await submitInHomeAndTeachingApplication(account);
  const tutoring = await serviceBySlug("school-subject-tutoring");
  await decidePendingItems(app.providerId, { [tutoring.id]: "لا توجد أسعار واضحة للمواد" });
  const admin = authenticatedClient("admin");
  const approved = await admin.rpc("admin_approve_provider_application_all", { p_provider_id: app.providerId });
  expect(approved.error).toBeNull();
  const asked = await admin.rpc("admin_provider_onboarding_action", {
    p_provider_id: app.providerId,
    p_action: "request_updated_details",
    p_reason_code: "updated_details_required",
    p_reason_public: "حدث بياناتك الشخصية",
  });
  expect(asked.error).toBeNull();

  const provider = await openAsProvider(browser, account);
  await provider.page.goto("/pro");
  await expect(provider.page.getByText("يطلب منك فريق فامي تعديلا", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(provider.page.getByRole("link").filter({ hasText: "الخدمات والأسعار" }).first()).toBeVisible();
  await expect(
    provider.page
      .getByRole("link")
      .filter({ hasText: "الخدمات والأسعار" })
      .filter({ hasText: "راجع هذا الجزء وأكمل البيانات الناقصة" }),
  ).toHaveCount(0);
  await snap(provider.page, "q3-provider-no-old-rejection");
  await provider.context.close();
});
