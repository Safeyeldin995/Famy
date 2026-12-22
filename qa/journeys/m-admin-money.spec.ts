/**
 * Journey h: admin money, on the real admin screens, and what the customer then sees.
 *
 *  h1-A an in-home InstaPay receipt on a cancelled booking: the customer sees honest copy
 *       (receipt still being checked), the admin sees «تحويل بانتظار التأكيد» (not «يلزم رد
 *       المبلغ»), confirms the receipt, then refunds it to the wallet from «مبالغ مستحقة
 *       الإعادة»; the customer sees the refund. Policy: never refund unconfirmed money.
 *  h1-B a captured card payment (online lesson, Paymob webhook simulated) on a booking the
 *       tutor cancels is returned to the wallet (automatically, or by the admin's refund).
 *  h2 wallet adjust: on /admin/customer/<id> the admin adds credit («إضافة رصيد», reason
 *     «تعويض» + note) and deducts credit («خصم رصيد», reason «تصحيح خطأ» + note); the
 *     customer's wallet page shows the new balance and both moves.
 *  h3 every «مطلوب منك» badge on /admin equals the number of items in the list it opens.
 *
 * Setup without a product UI: sitter and customer fixtures (inhome-helpers.ts header).
 */
import fs from "node:fs";
import { test, expect, db, openAs, snap, jpegFile } from "./fixtures";
import {
  newCustomerAccount, openAsCustomer, walletAvailable, money, requestLanguageLesson, tutorAccepts, bookingRow,
  latestPayment, simulatePaymobCardCapture, openAsLangTutor,
} from "./payments-helpers";
import { approvedSitter, newInHomeCustomer, bookSitter, sitterAccepts } from "./inhome-helpers";

async function adminRefundsToWallet(browser: import("@playwright/test").Browser, customerName: string) {
  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/payments?tab=refunds_due");
  await admin.page.getByRole("textbox", { name: "ابحث بالاسم أو رقم الحجز" }).fill(customerName);
  await expect(admin.page.locator('[data-testid="payment-list"][aria-busy="false"]'), "the search results are loaded").toBeVisible({ timeout: 30_000 });
  const refund = admin.page.getByRole("button", { name: "رد إلى المحفظة" });
  const card = admin.page.getByRole("row").filter({ hasText: customerName }).filter({ has: refund }).first();
  await expect(card, "the confirmed payment is in «مبالغ مستحقة الإعادة»").toBeVisible({ timeout: 30_000 });
  await expect(card.getByText("يلزم رد المبلغ")).toBeVisible();
  await card.getByRole("button", { name: "رد إلى المحفظة" }).click();
  const dialog = admin.page.getByRole("dialog");
  await expect(dialog.locator("#wallet-refund-amount"), "the refund dialog lets the admin refund").toBeVisible({ timeout: 15_000 });
  await dialog.locator("#wallet-refund-note").fill("رد مبلغ حجز ملغي");
  await snap(admin.page, "h1-admin-refund-dialog");
  await dialog.getByRole("button", { name: /^رد .*إلى المحفظة$/ }).click();
  return admin;
}

test("h1-A. cancelled InstaPay receipt: «تحويل بانتظار التأكيد», confirm receipt, then refund to the wallet", async ({ browser }) => {
  test.setTimeout(300_000);
  const sitter = await approvedSitter(browser, "h1a");
  const customer = await newInHomeCustomer("h1a");
  const { page, context } = await openAsCustomer(browser, customer);
  const { bookingId, shownTotal } = await bookSitter(page, sitter.providerId, customer.kidName, "instapay", "h1a");
  const pro = await sitterAccepts(browser, sitter.account, bookingId);
  await pro.context.close();
  await page.goto(`/booking/${bookingId}`);
  await page.locator("input[type=file]").first().setInputFiles(jpegFile("receipt.jpg"));
  await expect(page.getByText("تم رفع الإيصال وبانتظار مراجعة فامي").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^إلغاء الحجز/ }).first().click();
  const dialog = page.getByRole("dialog").or(page.locator("div.fixed.inset-0").filter({ has: page.getByRole("combobox") })).first();
  const select = dialog.getByRole("combobox");
  await expect(select.locator("option:not([disabled])").first()).toBeAttached({ timeout: 15_000 });
  await select.selectOption((await select.locator("option:not([disabled])").first().getAttribute("value"))!);
  await dialog.getByRole("button", { name: /^تأكيد/ }).click();
  await expect.poll(async () => (await db.from("bookings").select("status").eq("id", bookingId).single()).data?.status, { timeout: 30_000 }).toBe("cancelled");
  // Honest copy: Famy has not confirmed the money yet, so no refund is promised as done.
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText("تم إلغاء الحجز، وتراجع فامي إيصال التحويل").first(), "customer: receipt still being checked").toBeVisible({ timeout: 30_000 });
  await snap(page, "h1a-customer-cancelled-receipt");
  const before = await walletAvailable(customer.userId);

  // Admin: the unconfirmed receipt is a transfer to confirm, not a refund due.
  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/payments?tab=all");
  await admin.page.getByRole("textbox", { name: "ابحث بالاسم أو رقم الحجز" }).fill(customer.fullName);
  // Act only on the results for this search, not on the list shown before it.
  await expect(admin.page.locator('[data-testid="payment-list"][aria-busy="false"]'), "the search results are loaded").toBeVisible({ timeout: 30_000 });
  const card = admin.page.getByRole("row").filter({ hasText: customer.fullName }).filter({ hasText: "تحويل بانتظار التأكيد" }).first();
  await expect(card, "admin sees «تحويل بانتظار التأكيد»").toBeVisible({ timeout: 30_000 });
  await expect(card.getByText("يلزم رد المبلغ")).toHaveCount(0);
  await snap(admin.page, "h1a-admin-transfer-to-confirm");
  await card.getByRole("button", { name: "تأكيد الاستلام" }).click();
  const confirmBox = admin.page.getByRole("dialog");
  await expect(confirmBox).toBeVisible();
  await expect(confirmBox).toContainText(customer.fullName);
  await expect(confirmBox).toContainText(money(shownTotal));
  await confirmBox.getByRole("button", { name: "تأكيد الاستلام", exact: true }).click();
  await expect
    .poll(async () => (await db.from("payments").select("status").eq("booking_id", bookingId).order("created_at", { ascending: false }).limit(1).single()).data?.status, { timeout: 30_000 })
    .toBe("captured");
  await admin.context.close();

  const refunder = await adminRefundsToWallet(browser, customer.fullName);
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(before + shownTotal);
  await refunder.context.close();
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText(/أضيف المبلغ الذي دفعته إلى محفظتك/).first(), "booking page: money went to the wallet").toBeVisible({ timeout: 30_000 });
  await context.close();
});

test("h1-B. a captured card payment on a cancelled booking is refunded directly", async ({ browser }) => {
  test.setTimeout(300_000);
  const customer = await newCustomerAccount("h1b");
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  const total = Number((await bookingRow(bookingId)).price_total);
  await page.goto(`/online/lessons/${bookingId}`);
  await expect(page.getByRole("heading", { name: "ادفع ثمن الحصة" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.getByRole("heading", { name: "ادفع ثمن الحصة" }).locator("xpath=..").getByRole("button", { name: /^(ادفع الآن|ادفع .*)$/ }).click();
  await expect.poll(async () => (await latestPayment(bookingId))?.payment_method_type, { timeout: 30_000 }).toBe("online");
  await simulatePaymobCardCapture((await latestPayment(bookingId))!.id, total);
  await expect.poll(async () => (await latestPayment(bookingId))?.status, { timeout: 30_000 }).toBe("captured");
  // The tutor cancels; a card payment is returned by Famy (wallet or outside), shown to admin as a refund due.
  const tutor = await openAsLangTutor(browser);
  await tutor.page.goto(`/online/lessons/${bookingId}`);
  await tutor.page.getByRole("button", { name: "إلغاء هذه الحصة" }).click();
  const tdialog = tutor.page.getByRole("dialog").or(tutor.page.locator("div.fixed.inset-0").filter({ has: tutor.page.getByRole("combobox") })).first();
  const tsel = tdialog.getByRole("combobox");
  if (await tsel.count()) await tsel.selectOption((await tsel.locator("option:not([disabled])").first().getAttribute("value"))!);
  await tdialog.getByRole("button", { name: /تأكيد/ }).click();
  await expect.poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 }).toBe("cancelled");
  await tutor.context.close();
  const before = await walletAvailable(customer.userId);
  if (before < total) {
    const admin = await adminRefundsToWallet(browser, customer.fullName);
    await admin.context.close();
  }
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(total);
  await page.goto("/online/wallet");
  await expect(page.getByText(money(total)).first(), "wallet page shows the refund").toBeVisible({ timeout: 30_000 });
  await snap(page, "h1b-customer-wallet");
  await context.close();
});

test("h2. admin adds and deducts wallet credit with a reason; the customer's wallet shows both", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await newCustomerAccount("h2");
  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/customer/${customer.userId}`);
  const wallet = admin.page.getByRole("region", { name: "المحفظة" });
  await expect(wallet).toBeVisible({ timeout: 30_000 });

  await wallet.getByRole("button", { name: "إضافة رصيد" }).click();
  await admin.page.locator("#wallet-adjust-amount").fill("300");
  await admin.page.getByRole("radiogroup", { name: "السبب" }).getByRole("radio", { name: "تعويض" }).click();
  await admin.page.locator("#wallet-adjust-note").fill("تعويض عن تأخير الجليسة");
  await admin.page.getByRole("button", { name: /^إضافة 300/ }).click();
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(300);
  await expect(wallet.getByText(money(300)).first(), "admin sees the new balance").toBeVisible({ timeout: 30_000 });

  await wallet.getByRole("button", { name: "خصم رصيد" }).click();
  await admin.page.locator("#wallet-adjust-amount").fill("100");
  await admin.page.getByRole("radiogroup", { name: "السبب" }).getByRole("radio", { name: "تصحيح خطأ" }).click();
  await admin.page.locator("#wallet-adjust-note").fill("تصحيح رصيد أضيف بالخطأ");
  await admin.page.getByRole("button", { name: /^خصم 100/ }).click();
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(200);
  await snap(admin.page, "h2-admin-wallet");
  await admin.context.close();

  const { page, context } = await openAsCustomer(browser, customer);
  await page.goto("/online/wallet");
  await expect(page.getByText(money(200)).first(), "customer wallet balance").toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(money(300)).first(), "the credit is listed").toBeVisible();
  await expect(page.getByText(money(100)).first(), "the deduction is listed").toBeVisible();
  await snap(page, "h2-customer-wallet");
  await context.close();
});

/** The items of the list each «مطلوب منك» link opens (one rule per linked screen). */
function itemsOf(page: import("@playwright/test").Page, href: string) {
  const main = page.getByRole("main");
  if (href.startsWith("/admin/payments")) return main.getByRole("row").filter({ has: page.getByRole("link", { name: /^الحجز #/ }) });
  if (href.startsWith("/admin/bookings#online-session-reviews")) return main.getByRole("button", { name: "تجاهل المراجعة" });
  // Tutors with a pending subject group: one provider row each (the badge counts providers).
  if (href.startsWith("/admin/providers?queue=pending_teaching_groups") || href.startsWith("/admin/providers?queue=pending_services"))
    return main.locator("ul.divide-y > li");
  if (href.startsWith("/admin/providers?queue=")) return main.getByRole("link", { name: "مراجعة الطلب" });
  if (href.startsWith("/admin/service-requests")) return main.getByRole("listitem").filter({ hasNot: page.getByRole("navigation") }).filter({ has: page.getByRole("link") }).filter({ hasNotText: /^المدرسون والجليسات|^طلبات|^مستندات/ });
  if (href.startsWith("/admin/finance")) return main.getByTestId("admin-cash-blocked").filter({ visible: true });
  // Every other admin list marks its items the same way.
  if (/^\/admin\/(cases|bookings|price-change-requests|documents-expiring|online-lesson-issues|reports-ugc)\b/.test(href))
    return main.getByTestId("admin-row");
  throw new Error(`no list rule for the «مطلوب منك» link ${href}: add one to itemsOf`);
}

test("h3. every «مطلوب منك» badge equals the number of items in its list", async ({ browser }) => {
  test.setTimeout(240_000);
  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin");
  const region = admin.page.getByRole("region", { name: "مطلوب منك" });
  await expect(region).toBeVisible({ timeout: 30_000 });
  await admin.page.waitForLoadState("networkidle");
  const links = region.getByRole("link");
  const badges: { name: string; href: string; count: number }[] = [];
  for (let i = 0; i < (await links.count()); i += 1) {
    const name = (await links.nth(i).innerText()).replace(/\s+/g, " ").trim();
    const m = name.match(/(\d[\d,]*)$/);
    badges.push({ name, href: (await links.nth(i).getAttribute("href"))!, count: Number(m![1].replace(/,/g, "")) });
  }
  await snap(admin.page, "h3-admin-needs-you");
  expect(badges.length, "the seeded and journey data leave open items").toBeGreaterThan(0);
  const results: string[] = [];
  for (const b of badges) {
    await admin.page.goto(b.href);
    await admin.page.waitForLoadState("networkidle");
    const main = admin.page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    const items = itemsOf(admin.page, b.href);
    // Lists load after the page; wait up to 15 s for the badge count, then read what is shown.
    const shown = await expect
      .poll(() => items.count(), { timeout: 15_000 })
      .toBe(b.count)
      .then(() => b.count, () => items.count());
    await snap(admin.page, `h3-badge-${b.href.replace(/[^a-z_]+/gi, "-")}`);
    results.push(`${b.name} → ${b.href}: list has ${shown}`);
    if (shown !== b.count) fs.writeFileSync(`qa/report/journeys-screens/h3-${b.href.replace(/[^a-z_]+/gi, "-")}.yml`, await main.ariaSnapshot());
  }
  for (const [i, b] of badges.entries()) {
    expect(results[i], `badge «${b.name}» equals its list`).toBe(`${b.name} → ${b.href}: list has ${b.count}`);
  }
  await admin.context.close();
});
