/**
 * Journey (g): cancellations and refunds to the wallet, as the customer sees them.
 *
 * Online lessons with the seeded languages tutor, paid from the wallet on the real lesson
 * page (journey e2). Policy for online lessons: the admin setting
 * (src/lib/customerWallet/cancellationPolicy.ts, default 50% inside 4 hours).
 *  - g1 customer cancels inside the free window: no fee in the dialog, the lesson page
 *    shows «تم إلغاء هذه الحصة» and «لا توجد رسوم إلغاء», the full total is back in the wallet.
 *  - g2 customer cancels outside the free window (lesson moved to start in 1 hour): the
 *    dialog shows the fee, the lesson page shows the fee, the wallet gets total - fee.
 *  - g3 the tutor cancels a paid lesson: the customer sees «المدرس من ألغى» and gets the
 *    full total back in the wallet.
 *
 * Setup without a product UI: fresh customer + child, wallet credit (admin RPC), and time
 * passing for g2 (shiftLessonStart). See payments-helpers.ts.
 */
import { test, expect, snap, db } from "./fixtures";
import {
  newCustomerAccount, openAsCustomer, creditWallet, walletAvailable, requestLanguageLesson,
  tutorAccepts, openAsLangTutor, bookingRow, shiftLessonStart, money, egp,
} from "./payments-helpers";

async function paidLesson(browser: import("@playwright/test").Browser, label: string) {
  const customer = await newCustomerAccount(label);
  await creditWallet(customer.userId, 2000);
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  await page.goto(`/online/lessons/${bookingId}`);
  await expect(page.getByRole("heading", { name: "ادفع ثمن الحصة" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.getByRole("heading", { name: "ادفع ثمن الحصة" }).locator("xpath=..").getByRole("button", { name: "تأكيد", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ادفع ثمن الحصة" })).toHaveCount(0, { timeout: 30_000 });
  const total = Number((await bookingRow(bookingId)).price_total);
  expect(await walletAvailable(customer.userId)).toBe(2000 - total);
  return { customer, page, context, bookingId, total };
}

/** CancelBookingDialog (src/components/famio/ui.tsx) is an overlay with a reason list. */
function cancelOverlay(page: import("@playwright/test").Page) {
  return page.locator("div.fixed.inset-0").filter({ has: page.getByRole("combobox") });
}

async function chooseReason(page: import("@playwright/test").Page) {
  const dialog = cancelOverlay(page);
  await expect(dialog).toBeVisible();
  const select = dialog.getByRole("combobox");
  await expect(select.locator("option:not([disabled])").first()).toBeAttached({ timeout: 15_000 });
  const value = await select.locator("option:not([disabled])").first().getAttribute("value");
  await select.selectOption(value!);
  const note = dialog.locator("textarea");
  if (await note.count()) await note.fill("تغير الموعد");
  return dialog;
}

async function customerCancels(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "إلغاء الحصة" }).click();
  return chooseReason(page);
}

test("g1. customer cancels inside the free window: no fee, full refund to the wallet", async ({ browser }) => {
  test.setTimeout(300_000);
  const { customer, page, context, bookingId, total } = await paidLesson(browser, "g1");
  const dialog = await customerCancels(page);
  await expect(dialog.getByText(/فلن تكون هناك رسوم إلغاء/), "the dialog says there is no fee").toBeVisible();
  await snap(page, "g1-cancel-dialog");
  await dialog.getByRole("button", { name: "تأكيد" }).click();
  await expect(page.getByText("تم إلغاء هذه الحصة")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("لا توجد رسوم إلغاء")).toBeVisible();
  await snap(page, "g1-cancelled");
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(2000);
  await page.goto("/online/wallet");
  await expect(page.getByText(money(2000)).first(), "wallet page shows the refund").toBeVisible({ timeout: 30_000 });
  await snap(page, "g1-wallet");
  expect(total).toBeGreaterThan(0);
  await context.close();
});

test("g2. customer cancels outside the free window: fee shown and kept, rest back to the wallet", async ({ browser }) => {
  test.setTimeout(300_000);
  const { customer, page, context, bookingId, total } = await paidLesson(browser, "g2");
  await shiftLessonStart(bookingId, 60);
  await page.reload();
  // D1 (#741): hold the fee lookup. «تأكيد» must stay disabled until the fee is on screen.
  let releaseFee!: () => void;
  const feeHeld = new Promise<void>((resolve) => (releaseFee = resolve));
  await page.route("**/rest/v1/rpc/booking_cancellation_fee*", async (route) => {
    await feeHeld;
    await route.continue();
  });
  const dialog = await customerCancels(page);
  await expect(
    dialog.getByTestId("cancel-fee-loading"),
    "the dialog says the fee is loading",
  ).toBeVisible();
  await expect(
    dialog.getByTestId("cancel-booking-confirm"),
    "confirm waits for the fee",
  ).toBeDisabled();
  await snap(page, "g2-cancel-dialog-fee-loading");
  releaseFee();
  const feeText = dialog.getByText(/ج\.م/).first();
  await expect(feeText, "the dialog shows the late-cancel fee").toBeVisible({ timeout: 15_000 });
  const fee = egp(await feeText.innerText());
  expect(fee).toBeGreaterThan(0);
  expect(fee).toBeLessThanOrEqual(total);
  await expect(
    dialog.getByTestId("cancel-booking-confirm"),
    "confirm opens once the fee is shown",
  ).toBeEnabled();
  await snap(page, "g2-cancel-dialog-fee");
  await dialog.getByRole("button", { name: "تأكيد" }).click();
  await expect(page.getByText("تم إلغاء هذه الحصة")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/رسوم الإلغاء:/)).toContainText(money(fee));
  await snap(page, "g2-cancelled-fee");
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(2000 - fee);
  const { data: c } = await db.from("booking_cancellations").select("*").eq("booking_id", bookingId).maybeSingle();
  expect(c, "the cancellation record exists").not.toBeNull();
  await context.close();
});

test("g3. the tutor cancels a paid lesson: the customer sees it and gets the full total back", async ({ browser }) => {
  test.setTimeout(300_000);
  const { customer, page, context, bookingId } = await paidLesson(browser, "g3");
  const tutor = await openAsLangTutor(browser);
  // /pro/booking/<id> sends online lessons to /online/lessons/<id>; the tutor cancels there.
  await tutor.page.goto(`/pro/booking/${bookingId}`);
  await expect(tutor.page).toHaveURL(new RegExp(`/online/lessons/${bookingId}`), { timeout: 30_000 });
  await expect(tutor.page.getByTestId("online-lesson-headline")).toHaveText(/تم الدفع|الحصة جاهزة/, {
    timeout: 30_000,
  });
  await snap(tutor.page, "g3-tutor-lesson-page");
  // Provider copy, not the customer's «ننتظر تأكيد المدرس لطلبك» or «ادفع».
  await expect(tutor.page.getByText("ننتظر تأكيد المدرس لطلبك")).toHaveCount(0);
  const cancelBtn = tutor.page.getByRole("button", { name: "إلغاء هذه الحصة" });
  await expect(cancelBtn, "the tutor can cancel a confirmed lesson").toBeVisible({ timeout: 15_000 });
  await cancelBtn.click();
  const dialog = await chooseReason(tutor.page);
  // cancel_booking records no fee when the provider cancels: the dialog says the refund is full.
  await expect(dialog.getByText("سيسترد العميل المبلغ كاملا في محفظته على فامي", { exact: false })).toBeVisible();
  await snap(tutor.page, "g3-tutor-cancel-dialog");
  await dialog.getByRole("button", { name: /تأكيد/ }).click();
  await expect(tutor.page.getByText("ألغيت الحصة، واسترد العميل المبلغ كاملا")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 }).toBe("cancelled");
  await tutor.context.close();

  await page.goto(`/online/lessons/${bookingId}`);
  await expect(page.getByText("تم إلغاء هذه الحصة")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("المدرس من ألغى")).toBeVisible();
  await snap(page, "g3-customer-sees-tutor-cancel");
  await expect.poll(() => walletAvailable(customer.userId), { timeout: 30_000 }).toBe(2000);
  await page.goto("/online/wallet");
  await expect(page.getByText(money(2000)).first(), "wallet page shows the full refund").toBeVisible({ timeout: 30_000 });
  await snap(page, "g3-customer-wallet-refunded");
  await context.close();
});
