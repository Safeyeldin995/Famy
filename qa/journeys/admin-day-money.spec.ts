/**
 * Admin day, money: every action on the payments list and the customer wallet, on
 * the real admin screens against the seeded local stack. For each one: what the
 * confirm sheet says (name, amount, result), what the admin sees afterwards, the
 * list and the sidebar badge updating without a reload, and the database state.
 *
 * Setup without a product UI: the sitter and customer fixtures (inhome-helpers.ts
 * header) and newCustomerAccount (payments-helpers.ts header). Bookings, receipt
 * upload and cancellation go through the customer's real screens.
 */
import type { Browser, Page } from "@playwright/test";
import { test, expect, db, openAs, snap, jpegFile } from "./fixtures";
import {
  newCustomerAccount,
  openAsCustomer,
  walletAvailable,
  money,
  latestPayment,
} from "./payments-helpers";
import { approvedSitter, newInHomeCustomer, bookSitter, sitterAccepts } from "./inhome-helpers";

test.describe.configure({ mode: "serial" });

let sitter: Awaited<ReturnType<typeof approvedSitter>>;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  sitter = await approvedSitter(browser, "dm");
});

/** A booking paid by InstaPay (receipt uploaded), then cancelled by the customer. */
async function cancelledReceipt(browser: Browser, label: string) {
  const customer = await newInHomeCustomer(label);
  const { page, context } = await openAsCustomer(browser, customer);
  const { bookingId, shownTotal } = await bookSitter(
    page,
    sitter.providerId,
    customer.kidName,
    "instapay",
    label,
  );
  const pro = await sitterAccepts(browser, sitter.account, bookingId);
  await pro.context.close();
  await page.goto(`/booking/${bookingId}`);
  await page.locator("input[type=file]").first().setInputFiles(jpegFile("receipt.jpg"));
  await expect(page.getByText("تم رفع الإيصال وبانتظار مراجعة فامي").first()).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByRole("button", { name: /^إلغاء الحجز/ })
    .first()
    .click();
  const dialog = page
    .getByRole("dialog")
    .or(page.locator("div.fixed.inset-0").filter({ has: page.getByRole("combobox") }))
    .first();
  const select = dialog.getByRole("combobox");
  await expect(select.locator("option:not([disabled])").first()).toBeAttached({ timeout: 15_000 });
  await select.selectOption(
    (await select.locator("option:not([disabled])").first().getAttribute("value"))!,
  );
  await dialog.getByRole("button", { name: /^تأكيد/ }).click();
  await expect
    .poll(
      async () =>
        (await db.from("bookings").select("status").eq("id", bookingId).single()).data?.status,
      {
        timeout: 30_000,
      },
    )
    .toBe("cancelled");
  await context.close();
  return { customer, bookingId, total: shownTotal };
}

const paymentsBadge = (page: Page) =>
  page
    .locator("aside")
    .getByRole("link", { name: /^المدفوعات/ })
    .locator("[data-admin-badge]");

async function badgeCount(page: Page) {
  // allInnerTexts does not wait: at zero the badge is removed, possibly mid-read.
  const [text = ""] = await paymentsBadge(page).allInnerTexts();
  return Number(text.replace(/\D/g, "") || "0");
}

async function tabCount(page: Page, tab: RegExp) {
  const text = await page
    .getByRole("navigation", { name: "المدفوعات" })
    .getByRole("link", { name: tab })
    .innerText();
  return Number(text.replace(/\D/g, "") || "0");
}

const NEEDS_YOU = /^تحتاج قرارك/;

/** The payments list the admin opens first, searched by the customer's name. */
async function openPayments(browser: Browser, customerName: string) {
  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/payments");
  await expect(paymentsBadge(admin.page)).toBeVisible({ timeout: 30_000 });
  await admin.page.getByRole("textbox", { name: "ابحث بالاسم أو رقم الحجز" }).fill(customerName);
  await expect(admin.page.locator('[data-testid="payment-list"][aria-busy="false"]')).toBeVisible({
    timeout: 30_000,
  });
  const row = admin.page.getByRole("row").filter({ hasText: customerName });
  await expect(row).toHaveCount(1);
  await expect.poll(() => tabCount(admin.page, NEEDS_YOU)).toBeGreaterThan(0);
  // A marker that a full reload would erase: every update below must happen in place.
  await admin.page.evaluate(
    () => ((window as unknown as { __noReload: boolean }).__noReload = true),
  );
  return { ...admin, row };
}

async function expectNoReload(page: Page) {
  expect(
    await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload),
  ).toBe(true);
}

/** The sheet names the person, the amount and the result. */
async function expectSheet(page: Page, name: string, amount: number, result: string | RegExp) {
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  const lines = sheet.locator("dl > div");
  await expect(lines.filter({ hasText: "الاسم" }).first()).toContainText(name);
  await expect(lines.filter({ hasText: "المبلغ" }).first()).toContainText(money(amount));
  await expect(lines.filter({ hasText: "النتيجة" })).toContainText(result);
  return sheet;
}

async function confirmReceipt(
  page: Page,
  row: ReturnType<Page["getByRole"]>,
  name: string,
  total: number,
  shot?: string,
) {
  await row.getByRole("button", { name: "تأكيد الاستلام" }).click();
  const sheet = await expectSheet(
    page,
    name,
    total,
    "يسجل وصول المبلغ، ثم يظهر ضمن الاسترداد المستحق لترده إلى العميل",
  );
  await expect(sheet.getByRole("img", { name: "إيصال التحويل" })).toBeVisible({ timeout: 30_000 });
  if (shot) await snap(page, shot);
  await sheet.getByRole("button", { name: "تأكيد الاستلام", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator("[data-sonner-toast]").getByText("تم الحفظ").first()).toBeVisible();
  await expect(row.getByText("يلزم رد المبلغ")).toBeVisible({ timeout: 30_000 });
  await expect(row.getByRole("button", { name: "تأكيد الاستلام" })).toHaveCount(0);
}

test("dm1. confirm an InstaPay receipt, then refund it to the wallet", async ({ browser }) => {
  test.setTimeout(360_000);
  const { customer, bookingId, total } = await cancelledReceipt(browser, "dm1");
  const before = await walletAvailable(customer.userId);
  const { page, context, row } = await openPayments(browser, customer.fullName);
  const badge = await badgeCount(page);
  const needs = await tabCount(page, NEEDS_YOU);
  await expect(row.getByText("تحويل بانتظار التأكيد")).toBeVisible();

  await confirmReceipt(page, row, customer.fullName, total, "dm1-confirm-sheet");
  await expect.poll(async () => (await latestPayment(bookingId))?.status).toBe("captured");
  // Still a decision (the money has to go back), so the counts hold.
  await expect.poll(() => badgeCount(page)).toBe(badge);
  await expect.poll(() => tabCount(page, NEEDS_YOU)).toBe(needs);

  // The same refund from the bookings page names the customer too; back out without refunding.
  const bookings = await context.newPage();
  await bookings.goto(`/admin/bookings?booking=${bookingId}`);
  const item = bookings
    .getByRole("listitem")
    .filter({ hasText: `#${bookingId.replace(/-/g, "").slice(0, 6).toUpperCase()}` });
  const card = item.getByRole("region", { name: "المبالغ" });
  // The list can re-render while it settles; retry the toggle until it is open.
  await expect(async () => {
    if (!(await item.getByRole("button", { name: "إخفاء التفاصيل" }).isVisible())) {
      await item.getByRole("button", { name: "التفاصيل" }).click();
    }
    await expect(card).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await card.getByRole("button", { name: "رد إلى المحفظة" }).click();
  const other = await expectSheet(
    bookings,
    customer.fullName,
    total,
    `سيعاد إلى محفظة ${customer.fullName} في فامي`,
  );
  await other.getByRole("button", { name: "رجوع" }).click();
  await expect(other).toHaveCount(0);
  await bookings.close();

  await row.getByRole("button", { name: "رد إلى المحفظة" }).click();
  const sheet = await expectSheet(
    page,
    customer.fullName,
    total,
    `سيعاد إلى محفظة ${customer.fullName} في فامي`,
  );
  await sheet.locator("#wallet-refund-note").fill("رد مبلغ حجز ملغي");
  await snap(page, "dm1-wallet-refund-sheet");
  await sheet.getByRole("button", { name: /^رد .* إلى المحفظة$/ }).click();
  await expect(
    page.locator("[data-sonner-toast]").getByText(/أعيد .* إلى محفظة العميل/),
  ).toBeVisible();
  await expect(row).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => badgeCount(page)).toBe(badge - 1);
  await expect.poll(() => tabCount(page, NEEDS_YOU)).toBe(needs - 1);
  await expectNoReload(page);
  await expect.poll(() => walletAvailable(customer.userId)).toBe(before + total);
  await context.close();
});

test("dm2. reject an InstaPay receipt with a reason", async ({ browser }) => {
  test.setTimeout(360_000);
  const { customer, bookingId, total } = await cancelledReceipt(browser, "dm2");
  const before = await walletAvailable(customer.userId);
  const { page, context, row } = await openPayments(browser, customer.fullName);
  const badge = await badgeCount(page);
  const needs = await tabCount(page, NEEDS_YOU);

  await row.getByRole("button", { name: "رفض الإيصال" }).click();
  const sheet = await expectSheet(
    page,
    customer.fullName,
    total,
    "سيرفض الإيصال ويبلغ العميل بالسبب",
  );
  const reject = sheet.getByRole("button", { name: "رفض الإيصال", exact: true });
  await expect(reject, "a reason is required").toBeDisabled();
  await sheet.getByRole("textbox").fill("المبلغ لم يصل");
  await snap(page, "dm2-reject-sheet");
  await reject.click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator("[data-sonner-toast]").getByText("تم الحفظ").first()).toBeVisible();
  await expect(page.getByText("لا توجد مدفوعات مطابقة")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => badgeCount(page)).toBe(badge - 1);
  await expect.poll(() => tabCount(page, NEEDS_YOU)).toBe(needs - 1);
  await expectNoReload(page);
  await expect.poll(async () => (await latestPayment(bookingId))?.status).toBe("rejected");
  const saved = await db
    .from("payments")
    .select("rejection_reason")
    .eq("id", (await latestPayment(bookingId))!.id)
    .single();
  expect(saved.error).toBeNull();
  expect(saved.data!.rejection_reason).toBe("المبلغ لم يصل");
  expect(await walletAvailable(customer.userId)).toBe(before);
  await context.close();
});

test("dm3. record a manual refund", async ({ browser }) => {
  test.setTimeout(360_000);
  const { customer, bookingId, total } = await cancelledReceipt(browser, "dm3");
  const before = await walletAvailable(customer.userId);
  const { page, context, row } = await openPayments(browser, customer.fullName);
  const badge = await badgeCount(page);
  const needs = await tabCount(page, NEEDS_YOU);
  await confirmReceipt(page, row, customer.fullName, total);

  await row.getByRole("button", { name: "تسجيل رد يدوي" }).click();
  const sheet = await expectSheet(
    page,
    customer.fullName,
    total,
    "هذا تسجيل فقط، ولن يتم تحويل أي مبلغ",
  );
  const record = sheet.getByRole("button", { name: "تسجيل رد يدوي", exact: true });
  await expect(record, "a reference is required").toBeDisabled();
  await sheet.getByRole("textbox").fill("IPN-99887766");
  await snap(page, "dm3-manual-refund-sheet");
  await record.click();
  await expect(sheet).toHaveCount(0);
  await expect(row).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => badgeCount(page)).toBe(badge - 1);
  await expect.poll(() => tabCount(page, NEEDS_YOU)).toBe(needs - 1);
  await expectNoReload(page);
  await expect.poll(async () => (await latestPayment(bookingId))?.status).toBe("refunded");
  expect((await latestPayment(bookingId))!.metadata).toMatchObject({
    refund: { reference: "IPN-99887766", amount_refunded: total },
  });
  // A record only: nothing was added to the wallet.
  expect(await walletAvailable(customer.userId)).toBe(before);
  await context.close();
});

test("dm4. wallet: add credit, then deduct some of it", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await newCustomerAccount("dm4");
  const { page, context } = await openAs(browser, "admin");
  await page.goto(`/admin/customer/${customer.userId}`);
  const wallet = page.getByRole("region", { name: "المحفظة" });
  await expect(wallet).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));

  await wallet.getByRole("button", { name: "إضافة رصيد" }).click();
  let sheet = page.getByRole("dialog");
  await sheet.locator("#wallet-adjust-amount").fill("12500");
  await sheet.getByRole("radio", { name: "تعويض" }).click();
  await sheet.locator("#wallet-adjust-note").fill("تعويض عن تأخير الجليسة");
  await expectSheet(page, customer.fullName, 12500, /رصيده 0.*وسيصبح 12,500/);
  await snap(page, "dm4-wallet-add-sheet");
  await sheet.getByRole("button", { name: /^إضافة 12,500/ }).click();
  await expect(
    page.locator("[data-sonner-toast]").getByText(/تمت إضافة .* إلى المحفظة/),
  ).toBeVisible();
  await expect(wallet.getByText(money(12500)).first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => walletAvailable(customer.userId)).toBe(12500);

  await wallet.getByRole("button", { name: "خصم رصيد" }).click();
  sheet = page.getByRole("dialog");
  await sheet.locator("#wallet-adjust-amount").fill("2500");
  await sheet.getByRole("radio", { name: "تصحيح خطأ" }).click();
  await sheet.locator("#wallet-adjust-note").fill("تصحيح رصيد أضيف بالخطأ");
  await expectSheet(page, customer.fullName, 2500, /رصيده 12,500.*وسيصبح 10,000/);
  await snap(page, "dm4-wallet-deduct-sheet");
  await sheet.getByRole("button", { name: /^خصم 2,500/ }).click();
  await expect(page.locator("[data-sonner-toast]").getByText(/تم خصم .* من المحفظة/)).toBeVisible();
  await expect(wallet.getByText(money(10000)).first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => walletAvailable(customer.userId)).toBe(10000);
  await expectNoReload(page);
  const { data, error } = await db
    .from("customer_wallet_entries")
    .select("direction, amount")
    .eq("customer_id", customer.userId)
    .order("created_at");
  if (error) throw error;
  expect(data.map((e) => `${e.direction} ${Number(e.amount)}`)).toEqual([
    "credit 12500",
    "debit 2500",
  ]);
  await context.close();
});
