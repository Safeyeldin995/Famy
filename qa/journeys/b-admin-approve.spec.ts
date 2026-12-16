/**
 * Journey (b): the admin opens a submitted provider and approves the whole
 * application in ONE action («الموافقة على الطلب بالكامل»). Afterwards every
 * service and teaching group the provider applied for is approved, nothing the
 * provider did not apply for appears, and a customer sees exactly those services.
 */
import {
  test, expect, db, openAs, newProviderAccount, providerItems, snap,
  openAsProvider, applyViaWizard, serviceBySlug, providerIdFor, customerZoneNameAr,
} from "./fixtures";

const OTHER_SERVICE_NAMES = [
  "جليسة أطفال ليلية",
  "جليسة أطفال ليوم كامل",
  "دروس خصوصية في اللغات",
  "مساعدة في الواجبات",
  "زيارة تمريض منزلية",
  "تعلم لغات",
];

test("b. admin approves a provider application in one action; exactly the applied items become approved", async ({ browser }) => {
  test.setTimeout(180_000);
  const account = await newProviderAccount("b");
  // Catalog precondition (admin setting, not provider data): babysitting is offered in the
  // active zones, as the admin enables it in /admin/zones. The seed only enables tutoring there.
  const sitting = await serviceBySlug("hourly-babysitting");
  const { data: zones } = await db.from("zones").select("id").eq("is_active", true);
  const zs = await db.from("zone_services").upsert(
    (zones ?? []).map((z) => ({ zone_id: z.id, service_id: sitting.id })),
    { onConflict: "zone_id,service_id", ignoreDuplicates: true },
  );
  expect(zs.error).toBeNull();

  // The applicant goes through the real wizard, the same path a real provider takes.
  const providerSide = await openAsProvider(browser, account);
  await applyViaWizard(providerSide.page, account.fullName, "b", await customerZoneNameAr());
  await providerSide.context.close();
  const hourly = await serviceBySlug("hourly-babysitting");
  const app = {
    providerId: await providerIdFor(account.userId),
    serviceNames: [hourly.name_ar],
    serviceIds: [hourly.id],
    teachingGroups: 0,
  };

  const admin = await openAs(browser, "admin");
  const page = admin.page;
  await page.goto(`/admin/provider/${app.providerId}`);
  await expect(page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  await snap(page, "b-admin-review-before");

  // What the admin sees before deciding: exactly the services the provider applied for.
  const servicesSection = page.locator("section, div").filter({ has: page.locator("#admin-provider-services") }).last();
  for (const name of app.serviceNames) await expect(servicesSection.getByText(name).first()).toBeVisible();
  for (const name of OTHER_SERVICE_NAMES) await expect(servicesSection.getByText(name, { exact: true })).toHaveCount(0);

  // Before the decision nothing is approved yet: every applied service is still pending.
  const before = await providerItems(app.providerId);
  expect(before.services.map((r) => r.status), "services before the admin decides").toEqual(
    app.serviceIds.map(() => "pending"),
  );
  for (const name of app.serviceNames) {
    await expect(page.locator("li").filter({ hasText: name }).first().getByText("بانتظار المراجعة")).toBeVisible();
  }

  // ONE action: the approve-all button must be usable on a complete submitted application.
  const approveAll = page.getByRole("button", { name: "الموافقة على الطلب بالكامل" }).first();
  await expect(approveAll).toBeVisible();
  // Documents still waiting for review are approved by the same action, so the button is usable.
  await expect(approveAll).toBeEnabled({ timeout: 10_000 });
  await approveAll.click();
  await page.getByRole("dialog").getByRole("button", { name: "الموافقة على الطلب بالكامل" }).click();
  await expect(page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  await snap(page, "b-admin-review-after");

  // Admin screen after approval: provider approved, every applied item approved, none pending.
  await expect(page.locator("header").getByText(/معتمد|مقبول|APPROVED/).first()).toBeVisible();
  for (const name of app.serviceNames) {
    const row = page.locator("li").filter({ hasText: name }).first();
    await expect(row).toBeVisible();
    await expect(row.getByText("معتمد")).toBeVisible();
  }
  await expect(page.getByText("بانتظار المراجعة")).toHaveCount(0);
  await expect(page.getByText("حالة المجموعة: قيد المراجعة")).toHaveCount(0);
  for (const name of OTHER_SERVICE_NAMES) await expect(page.locator("li").filter({ hasText: name })).toHaveCount(0);

  // Server state: the same set, all approved; nothing the provider did not apply for.
  const items = await providerItems(app.providerId);
  expect(items.services.map((s) => s.service_id).sort()).toEqual([...app.serviceIds].sort());
  expect(items.services.every((s) => s.status === "approved")).toBe(true);
  expect(items.groups.every((g) => g.status === "approved")).toBe(true);
  expect(items.groups.every((g) => app.serviceIds.includes(g.service_id))).toBe(true);
  await admin.context.close();

  // Customer view: the provider's public page shows exactly the applied services.
  const customer = await openAs(browser, "customer");
  await customer.page.goto(`/provider/${app.providerId}`);
  for (const name of app.serviceNames) {
    await expect(customer.page.getByText(name).first()).toBeVisible({ timeout: 30_000 });
  }
  for (const name of OTHER_SERVICE_NAMES) await expect(customer.page.getByText(name, { exact: true })).toHaveCount(0);
  await snap(customer.page, "b-customer-provider-profile");
  // Bookable: the page lists only services the customer can book, offers the booking button,
  // and does not say the provider is unavailable.
  await expect(customer.page.getByRole("button", { name: /احجز مع/ }).or(customer.page.getByRole("link", { name: /احجز مع/ })).first()).toBeVisible();
  await expect(customer.page.getByText(/غير متاح للحجز الآن/)).toHaveCount(0);
  await customer.context.close();
});
