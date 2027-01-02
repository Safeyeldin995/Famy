import { test, expect, db, seed, storageStateFor, walletBalance, expectNoErrors } from "./fixtures";
import { LOCAL_CI_USERS } from "../fixtures.mjs";
import type { Page } from "@playwright/test";

const bookingCode = (id: string) => `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/** Opens one booking's details on /admin/bookings and returns its money card. */
async function openBookingMoney(page: Page, bookingId: string) {
  await page.goto(`/admin/bookings?booking=${bookingId}`);
  const row = page.getByTestId("admin-row").filter({ hasText: bookingCode(bookingId) });
  // The list can re-render while it settles; retry the toggle until it is open.
  await expect(async () => {
    if (!(await row.getByRole("button", { name: "إخفاء التفاصيل" }).isVisible())) {
      await row.getByRole("button", { name: "التفاصيل" }).click();
    }
    await expect(row.getByRole("region", { name: "المبالغ" })).toBeVisible({ timeout: 2_000 });
  }).toPass();
  return row.getByRole("region", { name: "المبالغ" });
}

// The admin session passed the TOTP screen in global setup (aal2).
test.use({ storageState: storageStateFor("admin") });

test.describe.serial("admin", () => {
  let reviewRowText = "";

  test("«اليوم» loads with no errors", async ({ page, errors }) => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "اليوم" })).toBeVisible();
    await expect(page.getByText("مطلوب منك").first()).toBeVisible();
    await expect(page.getByText("المشكلات").first()).toBeVisible();
    expectNoErrors(errors);
  });

  // The pages the old hosted "release gate admin" job checked (reports,
  // payments, monitoring, settings), now on the local stack with real data.
  for (const path of [
    "/admin/reports",
    "/admin/payments",
    "/admin/monitoring",
    "/admin/settings",
    "/admin/wallets",
  ]) {
    test(`release gate: ${path} loads with no errors`, async ({ page, errors }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expect(page.getByText("جار التحميل…")).toHaveCount(0);
      await expect(page.locator(".animate-pulse")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "حاول مرة أخرى" })).toHaveCount(0);
      expectNoErrors(errors);
    });
  }

  test("global search finds a customer by an international phone number", async ({
    page,
    errors,
  }) => {
    await page.goto("/admin");
    const search = page.getByPlaceholder("ابحث برقم الهاتف أو الاسم أو رقم الحجز");
    await search.fill(`+20${LOCAL_CI_USERS.customer.phone.slice(1)}`);
    const result = page.getByRole("button", { name: new RegExp(LOCAL_CI_USERS.customer.fullName) });
    await expect(result).toBeVisible();
    await result.click();
    await expect(page).toHaveURL(new RegExp(`/admin/customer/${seed.users.customer}`));
    await expect(page.getByText(LOCAL_CI_USERS.customer.fullName).first()).toBeVisible();
    expectNoErrors(errors);
  });

  test("refunds a held lesson to the wallet, once, and blocks an active one", async ({
    page,
    errors,
  }) => {
    const completed = seed.bookings.completed_lesson.bookingId;
    const upcoming = seed.bookings.upcoming_paid.bookingId;
    const before = await walletBalance(seed.users.customer);
    const { data: booking } = await db
      .from("bookings")
      .select("price_total")
      .eq("id", completed)
      .single();
    const price = Number(booking?.price_total);

    // An upcoming paid lesson cannot be refunded while it is still on.
    const upcomingCard = await openBookingMoney(page, upcoming);
    await expect(upcomingCard.getByRole("button", { name: "رد إلى المحفظة" })).toBeDisabled();
    await expect(upcomingCard.getByText("الحجز ما زال نشطا، ألغه أولا")).toBeVisible();

    const card = await openBookingMoney(page, completed);
    await card.getByRole("button", { name: "رد إلى المحفظة" }).click();
    const amount = page.getByRole("dialog").getByLabel("المبلغ", { exact: true });
    await expect(amount).toHaveValue(String(price));
    await page.getByLabel("السبب").fill("العميل اشتكى من الحصة");
    await page.getByRole("button", { name: /^رد \d.* إلى المحفظة$/ }).click();
    // The success toast. Scoped to the toast: once the money section refetches it also
    // shows a refunded note and the wallet line, and its text matches the same pattern.
    await expect(
      page.locator("[data-sonner-toast]").getByText(/أعيد .* إلى محفظة العميل/),
    ).toBeVisible();

    await expect.poll(() => walletBalance(seed.users.customer)).toBeCloseTo(before + price, 2);
    // Everything held is back with the customer: the action is now blocked.
    await expect(card.getByRole("button", { name: "رد إلى المحفظة" })).toBeDisabled();
    const { data: entries } = await db
      .from("customer_wallet_entries")
      .select("direction, amount, admin_id")
      .eq("booking_id", completed)
      .eq("direction", "credit");
    expect(entries?.filter((e) => e.admin_id === seed.users.admin)).toHaveLength(1);
    expectNoErrors(errors);
  });

  test("held money split journey (#1090)", async ({ page, errors }) => {
    const bookingId = seed.bookings.held_cancel.bookingId;
    await page.goto("/admin/bookings#held-money-queue");
  const row = page.getByTestId("admin-held-money-row").filter({
      hasText: bookingCode(bookingId),
    });
    await expect(row).toHaveCount(1);
    await row.locator("textarea").fill("تسوية تجريبية بنسبة مناصفة");
    await row.getByRole("button", { name: "تقسيم" }).click();
    const customerInput = row.getByLabel("مبلغ العميل");
    const providerInput = row.getByLabel("مبلغ مقدم الخدمة");
    const heldText = await row.locator(".font-semibold").first().textContent();
    const heldAmount = Number((heldText ?? "").replace(/[^\d.]/g, ""));
    expect(heldAmount).toBeGreaterThan(0);
    const half = Math.round(heldAmount / 2);
    await customerInput.fill(String(half));
    await providerInput.fill(String(heldAmount - half));
    await row.getByRole("button", { name: "تطبيق التقسيم" }).click();
    const confirm = page.getByRole("dialog");
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "تأكيد" }).click();
    await expect(page.getByText("تم تسوية المبلغ")).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({
      path: "/opt/cursor/artifacts/admin-held-money-split-desktop.png",
      fullPage: true,
    });
    expectNoErrors(errors);
  });

  test("held money split at 390px Arabic (#1090)", async ({ page, errors }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/bookings#held-money-queue");
    await page.screenshot({
      path: "/opt/cursor/artifacts/admin-held-money-queue-390.png",
      fullPage: true,
    });
    expectNoErrors(errors);
  });

  test("held money queue renders in Arabic at 390px (#1090)", async ({ page, errors }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/bookings#held-money-queue");
    await expect(page.getByText("مبالغ معلقة")).toBeVisible();
    const held = page.getByTestId("admin-held-money-row").filter({
      hasText: bookingCode(seed.bookings.held_review.bookingId),
    });
    await expect(held).toHaveCount(1);
    await page.screenshot({
      path: "/opt/cursor/artifacts/admin-held-money-queue-390.png",
      fullPage: true,
    });
    expectNoErrors(errors);
  });

  test("online review queue: attendance review and held money are settled together", async ({
    page,
    errors,
  }) => {
    await page.goto("/admin/bookings#online-session-reviews");
    const queue = page.getByText("مراجعات الحصص الأونلاين").locator("xpath=..");
    await expect(queue).toBeVisible();
    const row = page
      .getByTestId("admin-review-row")
      .filter({ hasText: "التقى الطالب والمدرس 12 دقيقة من أصل 30" });
    await expect(row).toHaveCount(1);
    reviewRowText = (await row.innerText()).trim();

    const held = page.getByTestId("admin-held-money-row").filter({
      hasText: bookingCode(seed.bookings.held_review.bookingId),
    });
    await expect(held, "money is held until admin decides (#1090)").toHaveCount(1);
    await held.locator("textarea").fill("تسوية مراجعة الحضور في الاختبار");
    await held.getByRole("button", { name: "كله للعميل" }).click();
    const confirm = page.getByRole("dialog");
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "تأكيد" }).click();
    await expect(page.getByText("تم تسوية المبلغ")).toBeVisible();

    const { data: reviews } = await db
      .from("online_session_admin_reviews")
      .select("status")
      .eq("booking_id", seed.bookings.held_review.bookingId);
    expect(reviews?.map((r) => r.status)).toEqual(["resolved"]);
    const { data: holds } = await db
      .from("booking_admin_money_holds")
      .select("status")
      .eq("booking_id", seed.bookings.held_review.bookingId);
    expect(holds?.map((h) => h.status)).toEqual(["resolved"]);
    expectNoErrors(errors);
  });

  // Regression for #568: the queue shows an Arabic reason, never the stored code.
  test("the review queue explains the reason in Arabic (no internal codes)", () => {
    expect(reviewRowText).not.toMatch(/[a-z]+_[a-z_]+/);
    expect(reviewRowText).not.toMatch(/Online session evidence/);
  });

  test("creates a promo code limited to online lessons", async ({ page, errors }) => {
    const code = `WEB${Date.now().toString(36).toUpperCase()}`;
    await page.goto("/admin/promo-codes");
    await page.getByRole("button", { name: "كود خصم جديد" }).click();
    const form = page.getByRole("heading", { name: "كود خصم جديد" }).locator("xpath=..");
    await form.getByLabel("الرمز").fill(code);
    await form.getByLabel("نوع الحجز").selectOption({ label: "الحصص الأونلاين فقط" });
    await form.getByLabel("نوع الخصم").selectOption({ label: "نسبة مئوية" });
    await form.getByLabel("الخصم (%)").fill("15");
    await page.getByRole("button", { name: "إنشاء الكود" }).click();
    await expect(page.getByText("تم إنشاء كود الخصم")).toBeVisible();

    const { data: promo } = await db
      .from("promo_codes")
      .select("applicable_mode, discount_type, discount_value, is_active")
      .eq("code", code)
      .single();
    expect(promo).toMatchObject({
      applicable_mode: "online",
      discount_type: "percentage",
      is_active: true,
    });
    expect(Number(promo?.discount_value)).toBe(15);
    expectNoErrors(errors);
  });
  test("«الإشعارات»: test notification shows in the log; problems card opens failures", async ({
    page,
    errors,
  }) => {
    await page.goto("/admin/notifications?tab=setup");
    await expect(page.getByRole("heading", { name: "الإشعارات والعروض", level: 1 })).toBeVisible();
    await expect(page.getByText("الأجهزة التي تصلها الإشعارات")).toBeVisible();
    // #699: the test email goes to an address the admin types; the card shows each channel.
    await page.getByLabel("إرسال البريد إلى (اختياري)").fill("famy.e2e.test@example.com");
    await page.getByRole("button", { name: "أرسل لي إشعارا تجريبيا" }).click();
    await expect(page.getByText("إشعار على الهاتف", { exact: true })).toBeVisible();
    await expect(page.getByText("بريد إلكتروني", { exact: true })).toBeVisible();

    const { data: test } = await db
      .from("notifications")
      .select("id")
      .eq("user_id", seed.users.admin)
      .eq("type", "admin_test")
      .order("created_at", { ascending: false })
      .limit(1)
      .single();
    expect(test?.id).toBeTruthy();
    const { data: outbox } = await db
      .from("notification_outbox")
      .select("status")
      .eq("notification_id", test!.id)
      .single();
    expect(["queued", "processing", "no_device", "sent"]).toContain(outbox?.status);
    const { data: email } = await db
      .from("notification_email_outbox")
      .select("status, override_email")
      .eq("notification_id", test!.id)
      .single();
    expect(email?.override_email).toBe("famy.e2e.test@example.com");
    expect(["queued", "processing", "sent", "failed", "not_configured"]).toContain(email?.status);

    await page.getByRole("link", { name: "راجع النتيجة في السجل" }).click();
    await expect(page.getByRole("tab", { name: "السجل" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("إشعار تجريبي من فامي").first()).toBeVisible();

    await page.goto("/admin/notifications?tab=log&status=failures&days=7");
    await expect(page.getByLabel("الحالة")).toHaveValue("failures");
    await expect(page.getByRole("button", { name: "حاول مرة أخرى" })).toHaveCount(0);
    expectNoErrors(errors);
  });

  test("«إشعار جماعي»: the audience count matches the database", async ({ page, errors }) => {
    await page.goto("/admin/campaigns");
    await expect(page).toHaveURL(/\/admin\/notifications\?tab=broadcast/);
    // AdminPicker: a button that opens a sheet of option buttons.
    await page.getByLabel("الفئة المستهدفة").click();
    await page.getByRole("dialog").getByRole("button", { name: "الجليسات", exact: true }).click();
    await page.getByRole("button", { name: "كم شخصا ستصله الحملة؟" }).click();
    const { data: expected, error } = await db.rpc("famy_campaign_audience", {
      p_target: "providers_babysitting",
    });
    expect(error).toBeNull();
    const count = Array.isArray(expected) ? expected.length : 0;
    await expect(page.getByText(new RegExp(`ستصل إلى\\s*${count}`))).toBeVisible();
    expectNoErrors(errors);
  });
});

test.describe("held money party screenshots (#1090)", () => {
  test.use({ storageState: storageStateFor("customer") });
  test("customer wallet in Arabic at 390px", async ({ page, errors }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/wallet");
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.screenshot({
      path: "/opt/cursor/artifacts/customer-wallet-held-split-390.png",
      fullPage: true,
    });
    expectNoErrors(errors);
  });
});

test.describe("held money provider screenshot (#1090)", () => {
  test.use({ storageState: storageStateFor("tutor") });
  test("provider earnings in Arabic at 390px", async ({ page, errors }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pro/earnings");
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.screenshot({
      path: "/opt/cursor/artifacts/provider-earnings-held-split-390.png",
      fullPage: true,
    });
    expectNoErrors(errors);
  });
});
