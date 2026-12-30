/**
 * Journey (e): the customer pays, and sees the paid state and the right wallet balance.
 *
 * Online lessons (seeded languages tutor, real /online/tutors request flow, tutor accepts
 * on the real lesson page, customer pays on the real lesson page):
 *  - e1 card only: wallet empty, the page shows the full card amount; the customer presses
 *    pay; Paymob is simulated through the same server RPCs (see payments-helpers.ts);
 *    the customer then sees the lesson as paid.
 *  - e2 wallet covers the total: «رصيدك يكفي هذه الحصة», pay, paid, balance goes down by the total.
 *  - e3 wallet partial + card: wallet part and card remainder shown before paying, wallet
 *    reaches zero, card remainder captured by the webhook, lesson paid.
 *
 * Setup without a product UI: fresh customer + child, wallet credit (admin RPC), Paymob
 * checkout and webhook (see payments-helpers.ts header).
 *
 * Not covered yet: in-home InstaPay (receipt, admin confirm), cash, and the admin payment
 * view of these payments (listed in the PR).
 */
import { test, expect, snap } from "./fixtures";
import {
  newCustomerAccount, openAsCustomer, creditWallet, walletAvailable, requestLanguageLesson,
  tutorAccepts, latestPayment, bookingRow, simulatePaymobCardCapture, money,
} from "./payments-helpers";

/** «تأكيد» when the wallet covers the total, otherwise the card pay button. */
const PAY_BUTTON = /^(تأكيد|ادفع الآن|ادفع .*)$/;

async function payPanel(page: import("@playwright/test").Page) {
  const panel = page.getByRole("heading", { name: "ادفع ثمن الحصة" }).locator("xpath=..");
  await expect(panel).toBeVisible({ timeout: 30_000 });
  // The panel reads the wallet balance and payment methods before the button works.
  await page.waitForLoadState("networkidle");
  return panel;
}

async function expectPaid(page: import("@playwright/test").Page, bookingId: string) {
  await page.goto(`/online/lessons/${bookingId}`);
  // Paid: the pay panel and the «pay before» deadline are gone, progress shows payment done.
  await expect(page.getByTestId("online-lesson-headline")).toHaveText(/تم الدفع|الحصة جاهزة/, {
    timeout: 30_000,
  });
  await expect(page.getByRole("heading", { name: "ادفع ثمن الحصة" }), "the customer sees the lesson as paid").toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(/ادفع قبل/)).toHaveCount(0);
  await expect(
    page.getByRole("list", { name: "خطوات الحصة" }).getByText("الدفع", { exact: true }),
  ).toBeVisible();
}

test("e1. card only: full amount by card, webhook captures, the customer sees paid", async ({ browser }) => {
  test.setTimeout(240_000);
  const customer = await newCustomerAccount("e1");
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  const total = Number((await bookingRow(bookingId)).price_total);

  await page.goto(`/online/lessons/${bookingId}`);
  const panel = await payPanel(page);
  await expect(panel.getByText(money(total)).first(), "card amount equals the lesson total").toBeVisible();
  await snap(page, "e1-card-before-pay");
  await panel.getByRole("button", { name: PAY_BUTTON }).click();
  // Locally Paymob is not reachable; the payment row the button created is what Paymob charges.
  await expect.poll(async () => (await latestPayment(bookingId))?.payment_method_type, { timeout: 30_000 }).toBe("online");
  const payment = (await latestPayment(bookingId))!;
  expect(Number(payment.amount)).toBe(total);
  await simulatePaymobCardCapture(payment.id, total);
  await expectPaid(page, bookingId);
  await snap(page, "e1-card-paid");
  expect((await latestPayment(bookingId))!.status).toBe("captured");
  await context.close();
});

test("e2. wallet covers the total: the customer pays from the wallet and sees paid", async ({ browser }) => {
  test.setTimeout(240_000);
  const customer = await newCustomerAccount("e2");
  await creditWallet(customer.userId, 2000);
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  const total = Number((await bookingRow(bookingId)).price_total);

  await page.goto(`/online/lessons/${bookingId}`);
  const panel = await payPanel(page);
  await expect(panel.getByText("رصيدك يكفي هذه الحصة")).toBeVisible();
  await snap(page, "e2-wallet-before-pay");
  await panel.getByRole("button", { name: PAY_BUTTON }).click();
  await expect(page.getByRole("heading", { name: "ادفع ثمن الحصة" })).toHaveCount(0, { timeout: 30_000 });
  await expectPaid(page, bookingId);
  await snap(page, "e2-wallet-paid");
  expect(await walletAvailable(customer.userId)).toBe(2000 - total);
  await page.goto("/online/wallet");
  await expect(page.getByText(money(2000 - total)).first(), "wallet page shows the new balance").toBeVisible({ timeout: 30_000 });
  await snap(page, "e2-wallet-balance");
  await context.close();
});

test("e3. wallet partial + card: split shown before paying, card remainder captured, paid", async ({ browser }) => {
  test.setTimeout(240_000);
  const customer = await newCustomerAccount("e3");
  await creditWallet(customer.userId, 50);
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  const total = Number((await bookingRow(bookingId)).price_total);
  expect(total).toBeGreaterThan(50);

  await page.goto(`/online/lessons/${bookingId}`);
  const panel = await payPanel(page);
  await expect(panel.getByText(/خصم من المحفظة:/)).toContainText(money(50));
  await expect(panel.getByText(money(total - 50)).first(), "card remainder shown before paying").toBeVisible();
  await snap(page, "e3-split-before-pay");
  await panel.getByRole("button", { name: PAY_BUTTON }).click();
  await expect.poll(async () => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(0);
  const payment = (await latestPayment(bookingId))!;
  expect(Number(payment.amount), "card part after the wallet part").toBe(total - 50);
  await simulatePaymobCardCapture(payment.id, total - 50);
  await expectPaid(page, bookingId);
  await snap(page, "e3-split-paid");
  await context.close();
});
