/**
 * Journey h: admin money, on the real admin screens, and what the customer then sees.
 *
 *  h1 refund: an in-home visit paid by InstaPay (receipt uploaded) is cancelled by the
 *     customer, so Famy holds money to return. The admin opens /admin/payments, tab
 *     «مبالغ مستحقة الإعادة», presses «إعادة المبلغ إلى محفظة العميل» and confirms; the
 *     customer's wallet shows the amount and the booking page says it went to the wallet.
 *  h2 wallet adjust: on /admin/customer/<id> the admin adds credit («إضافة رصيد», reason
 *     «تعويض» + note) and deducts credit («خصم رصيد», reason «تصحيح خطأ» + note); the
 *     customer's wallet page shows the new balance and both moves.
 *  h3 every «مطلوب منك» badge on /admin equals the number of items in the list it opens.
 *
 * Known red (kept red on purpose):
 *  - h1: /admin/payments lists the cancelled InstaPay booking under «مبالغ مستحقة الإعادة»
 *    («يلزم رد المبلغ»: client moneyHeld() in src/lib/payments/refundOwed.ts counts a
 *    pending_review receipt as held), but «إعادة المبلغ إلى محفظة العميل» opens a blocked
 *    dialog «لا توجد مبالغ محتجزة لهذا الحجز» (server refund terms count only captured
 *    money; AdminRefundToWalletDialog in src/components/admin/AdminBookingMoneyCard.tsx).
 *    Client list and server terms disagree; needs a policy decision (confirm the transfer
 *    first, or refund an unconfirmed receipt).
 *  - h3: «مواد تحتاج موافقة» shows 2 but /admin/providers?queue=pending_teaching_groups lists 0.
 *
 * Setup without a product UI: sitter and customer fixtures (inhome-helpers.ts header).
 */
import fs from "node:fs";
import { test, expect, db, openAs, snap, jpegFile } from "./fixtures";
import { newCustomerAccount, openAsCustomer, walletAvailable, money } from "./payments-helpers";
import { approvedSitter, newInHomeCustomer, bookSitter, sitterAccepts } from "./inhome-helpers";

test("h1. admin refunds a held InstaPay payment to the wallet; the customer sees it", async ({ browser }) => {
  test.setTimeout(300_000);
  const sitter = await approvedSitter(browser, "h1");
  const customer = await newInHomeCustomer("h1");
  const { page, context } = await openAsCustomer(browser, customer);
  const { bookingId, shownTotal } = await bookSitter(page, sitter.providerId, customer.kidName, "instapay", "h1");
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
  const before = await walletAvailable(customer.userId);

  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/payments");
  await admin.page.getByRole("link", { name: /^مبالغ مستحقة الإعادة/ }).click();
  const refund = admin.page.getByRole("button", { name: "إعادة المبلغ إلى محفظة العميل" });
  const card = admin.page.locator("article, li, section, div").filter({ hasText: customer.fullName }).filter({ has: refund }).last();
  await expect(card, "the held payment is in the refunds list").toBeVisible({ timeout: 30_000 });
  await snap(admin.page, "h1-admin-refund-due");
  await card.getByRole("button", { name: "إعادة المبلغ إلى محفظة العميل" }).click();
  const refundDialog = admin.page.getByRole("dialog");
  await expect(refundDialog).toBeVisible();
  await snap(admin.page, "h1-admin-refund-dialog");
  // The list says the money must be returned, so the dialog must offer the refund amount.
  await expect(refundDialog.locator("#wallet-refund-amount"), "the refund dialog lets the admin refund").toBeVisible({ timeout: 15_000 });
  await refundDialog.locator("#wallet-refund-note").fill("إلغاء بعد تحويل إنستاباي");
  await refundDialog.getByRole("button", { name: /^إعادة/ }).last().click();
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(before + shownTotal);
  await snap(admin.page, "h1-admin-refunded");
  await admin.context.close();

  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText(/أضيف المبلغ الذي دفعته إلى محفظتك/).first(), "booking page: money went to the wallet").toBeVisible({ timeout: 30_000 });
  await page.goto("/online/wallet");
  await expect(page.getByText(money(before + shownTotal)).first(), "wallet page shows the refund").toBeVisible({ timeout: 30_000 });
  await snap(page, "h1-customer-wallet");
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
  if (href.startsWith("/admin/payments")) return main.getByRole("listitem").filter({ has: page.getByRole("link", { name: /^الحجز #/ }) });
  if (href.startsWith("/admin/bookings#online-session-reviews")) return main.getByRole("button", { name: "تجاهل المراجعة" });
  if (href.startsWith("/admin/providers?queue=pending_teaching_groups") || href.startsWith("/admin/providers?queue=pending_services"))
    return main.getByRole("link", { name: /مراجعة$/ });
  if (href.startsWith("/admin/providers?queue=")) return main.getByRole("link", { name: "مراجعة الطلب" });
  if (href.startsWith("/admin/service-requests")) return main.getByRole("listitem").filter({ hasNot: page.getByRole("navigation") }).filter({ has: page.getByRole("link") }).filter({ hasNotText: /^المدرسون والجليسات|^طلبات|^مستندات/ });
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
