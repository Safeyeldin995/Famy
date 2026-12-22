/**
 * Journey g-home: in-home cancellations and wallet refunds, as each person sees them.
 *
 *  g-home-1 the customer books the sitter paying from the wallet (real /book flow), the
 *           sitter accepts, the customer cancels inside the free window on /booking/<id>:
 *           the dialog says there is no fee, the page shows the refund notice (#917/#918)
 *           and the full total is back in the wallet (balance and wallet page).
 *  g-home-2 the sitter cancels a wallet-paid visit on /pro/booking/<id>: the customer gets
 *           the full total back in the wallet and the page says the money went back.
 *
 * Known red (kept red on purpose): g-home-2. The wallet IS refunded, but the customer's
 * closed booking page says nothing about it. The provider-cancel refund sets the payment to
 * status "refunded" (metadata.refund.channel = customer_wallet), and useBookingPayment only
 * loads BOOKING_PAYMENT_QUERY_STATUSES (src/lib/payments/bookingPaymentVisibility.ts:2, no
 * "refunded"), so ClosedBookingWalletRefund never gets the row. (refundedToWallet in
 * src/lib/payments/refundOwed.ts now recognises that metadata shape, unit-tested.)
 *
 * Setup without a product UI: sitter and customer fixtures (inhome-helpers.ts header) and a
 * wallet credit (admin_wallet_adjust RPC; the admin screen for it is journey h).
 */
import type { Browser, Page } from "@playwright/test";
import { test, expect, db, snap } from "./fixtures";
import { openAsCustomer, creditWallet, walletAvailable, money } from "./payments-helpers";
import { approvedSitter, newInHomeCustomer, bookSitter, sitterAccepts } from "./inhome-helpers";

const REFUND_NOTICE = /أضيف المبلغ الذي دفعته إلى محفظتك|استرد.*محفظت|أعيد.*محفظت/;

async function walletPaidVisit(browser: Browser, label: string) {
  const sitter = await approvedSitter(browser, label);
  const customer = await newInHomeCustomer(label);
  await creditWallet(customer.userId, 2000);
  const { page, context } = await openAsCustomer(browser, customer);
  const { bookingId, shownTotal } = await bookSitter(page, sitter.providerId, customer.kidName, "wallet", label);
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(2000 - shownTotal);
  const pro = await sitterAccepts(browser, sitter.account, bookingId);
  return { sitter, customer, page, context, bookingId, shownTotal, pro };
}

async function reasonDialog(page: Page) {
  const dialog = page.getByRole("dialog").or(page.locator("div.fixed.inset-0").filter({ has: page.getByRole("combobox") })).first();
  await expect(dialog).toBeVisible();
  const select = dialog.getByRole("combobox");
  if (await select.count()) {
    await expect(select.locator("option:not([disabled])").first()).toBeAttached({ timeout: 15_000 });
    const value = await select.locator("option:not([disabled])").first().getAttribute("value");
    await select.selectOption(value!);
  }
  const note = dialog.locator("textarea");
  if (await note.count()) await note.fill("تغير الموعد");
  return dialog;
}

test("g-home-1. customer cancels a wallet-paid visit in the free window: no fee, full refund, notice", async ({ browser }) => {
  test.setTimeout(300_000);
  const { customer, page, context, bookingId, shownTotal, pro } = await walletPaidVisit(browser, "gh1");
  await pro.context.close();
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText("الإلغاء مجاني").first(), "the page says cancelling is free now").toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^إلغاء الحجز/ }).first().click();
  const dialog = await reasonDialog(page);
  await expect(dialog.getByText(/رسوم/), "the dialog announces no fee").toHaveCount(0);
  await snap(page, "ghome1-cancel-dialog");
  await dialog.getByRole("button", { name: /^تأكيد/ }).click();
  await expect.poll(async () => (await db.from("bookings").select("status").eq("id", bookingId).single()).data?.status, { timeout: 30_000 }).toBe("cancelled");
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText(REFUND_NOTICE).first(), "the page says the money went back to the wallet").toBeVisible({ timeout: 30_000 });
  await snap(page, "ghome1-cancelled");
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(2000);
  await page.goto("/online/wallet");
  await expect(page.getByText(money(2000)).first(), "wallet page shows the full refund").toBeVisible({ timeout: 30_000 });
  await snap(page, "ghome1-wallet");
  expect(shownTotal).toBeGreaterThan(0);
  await context.close();
});

test("g-home-2. the sitter cancels a wallet-paid visit: the customer gets the full total back", async ({ browser }) => {
  test.setTimeout(300_000);
  const { customer, page, context, bookingId, pro } = await walletPaidVisit(browser, "gh2");
  await pro.page.goto(`/pro/booking/${bookingId}`);
  await pro.page.getByRole("button", { name: "إلغاء الحجز", exact: true }).click();
  const dialog = await reasonDialog(pro.page);
  await snap(pro.page, "ghome2-sitter-cancel-dialog");
  await dialog.getByRole("button", { name: /^(تأكيد|إلغاء الحجز)/ }).last().click();
  await expect.poll(async () => (await db.from("bookings").select("status").eq("id", bookingId).single()).data?.status, { timeout: 30_000 }).toBe("cancelled");
  await pro.context.close();
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(2000);
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText(REFUND_NOTICE).first(), "the customer is told the money is back in the wallet").toBeVisible({ timeout: 30_000 });
  await snap(page, "ghome2-customer-cancelled");
  await context.close();
});
