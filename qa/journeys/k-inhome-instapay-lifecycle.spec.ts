/**
 * Journeys e-home (InstaPay) and f-home: an in-home babysitting visit paid by InstaPay,
 * from request to completed, the admin confirming the transfer, the rating, and the
 * sitter's earnings, on real routes as each person sees them.
 *
 *  1. The customer books through /book/<providerId> choosing «إنستاباي» (inhome-helpers).
 *  2. The sitter accepts on /pro/booking/<id>; the customer uploads the receipt on
 *     /booking/<id> and sees «بانتظار مراجعة فامي».
 *  3. Visit lifecycle as the product runs it: sitter «في الطريق» → «وصلت» → customer
 *     «تأكيد الوصول» (starts the session) → sitter «إنهاء» → customer «نعم، انتهت» → completed.
 *  4. The customer rates the visit; the sitter's /pro/earnings shows price_provider_net.
 *  5. The admin confirms the transfer in /admin/payments (tab «إيصالات»); the server allows
 *     it only after the visit (#788). The customer then sees «تم تأكيد الدفع».
 *
 * Known red (kept red on purpose): step 5. The completed view of /booking/<id> renders no
 * PaymentBlock (src/pages/booking.id.tsx, view === "completed"), so a receipt confirmed
 * after the visit (the only time the server allows it) is never shown to the customer.
 *
 * Setup without a product UI: the sitter and customer fixtures (inhome-helpers.ts header)
 * and time passing (shiftVisit): the visit is moved to start now so the sitter's steps
 * open, and the started session is moved 4 hours back so «إنهاء» opens.
 */
import { test, expect, db, openAs, snap, jpegFile } from "./fixtures";
import { openAsCustomer, money } from "./payments-helpers";
import { approvedSitter, newInHomeCustomer, bookSitter, sitterAccepts, shiftVisit } from "./inhome-helpers";

/** Some steps ask «are you sure?» in a dialog; confirm it when it opens. */
async function confirmDialog(page: import("@playwright/test").Page) {
  const dialog = page.getByRole("dialog");
  const opened = await dialog.waitFor({ timeout: 5_000 }).then(() => true, () => false);
  if (opened) await dialog.getByRole("button", { name: /^(تأكيد|نعم.*|إنهاء)$/ }).last().click();
}

const status = async (id: string) => (await db.from("bookings").select("status").eq("id", id).single()).data?.status;

test("e-home InstaPay + f-home. receipt, visit to completed, admin confirms, rating, sitter earnings", async ({ browser }) => {
  test.setTimeout(360_000);
  const sitter = await approvedSitter(browser, "fhome");
  const customer = await newInHomeCustomer("fhome");
  const { page, context } = await openAsCustomer(browser, customer);
  const { bookingId, shownTotal } = await bookSitter(page, sitter.providerId, customer.kidName, "instapay", "fhome");
  const pro = await sitterAccepts(browser, sitter.account, bookingId);

  // Receipt upload on the customer's booking page.
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText(/إنستاباي/).first()).toBeVisible({ timeout: 30_000 });
  await page.locator("input[type=file]").first().setInputFiles(jpegFile("receipt.jpg"));
  await expect(page.getByText("تم رفع الإيصال وبانتظار مراجعة فامي").first(), "receipt waiting for Famy").toBeVisible({ timeout: 30_000 });
  await snap(page, "ehome-instapay-receipt-uploaded");

  // The visit day: the sitter's steps open around the start time.
  await shiftVisit(bookingId, 10);
  await pro.page.goto(`/pro/booking/${bookingId}`);
  await pro.page.getByRole("button", { name: "في الطريق", exact: true }).click();
  await confirmDialog(pro.page);
  await expect.poll(() => status(bookingId), { timeout: 30_000 }).toBe("on_the_way");
  await pro.page.getByRole("button", { name: "وصلت", exact: true }).click();
  await confirmDialog(pro.page);
  await expect.poll(() => status(bookingId), { timeout: 30_000 }).toBe("arrived");

  await page.goto(`/booking/${bookingId}`);
  await page.getByRole("button", { name: "تأكيد الوصول" }).click();
  await expect(page.getByRole("dialog", { name: "هل وصل مقدم الخدمة؟" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "تأكيد", exact: true }).click();
  // The customer's confirmation starts the session (no separate «ابدأ» step).
  await expect.poll(() => status(bookingId), { timeout: 30_000 }).toBe("in_progress");
  await expect(page.getByRole("heading", { name: /بدأ .* الخدمة/ }), "customer sees the visit started").toBeVisible({ timeout: 30_000 });
  // Four hours pass.
  const past = new Date(Date.now() - (4 * 60 + 1) * 60_000).toISOString();
  await shiftVisit(bookingId, -(4 * 60 + 1), { session_started_at: past, arrival_confirmed_at: past });
  await pro.page.goto(`/pro/booking/${bookingId}`);
  await pro.page.getByRole("button", { name: "إنهاء", exact: true }).click();
  await confirmDialog(pro.page);
  await expect.poll(() => status(bookingId), { timeout: 30_000 }).toBe("completion_requested");
  await snap(pro.page, "fhome-sitter-requested-completion");

  await page.goto(`/booking/${bookingId}`);
  await page.getByRole("button", { name: "نعم، انتهت" }).click();
  await confirmDialog(page);
  await expect.poll(() => status(bookingId), { timeout: 30_000 }).toBe("completed");
  await expect(page.getByText("انتهى الحجز").first(), "the customer sees the visit finished").toBeVisible({ timeout: 30_000 });
  await snap(page, "fhome-customer-completed");

  // Rating.
  await page.getByRole("button", { name: "5 من 5 نجوم" }).click();
  await page.getByPlaceholder("أخبرنا برأيك (اختياري)").fill("جليسة ممتازة، رحلة تجربة");
  await page.getByRole("button", { name: "إرسال التقييم" }).click();
  await expect(page.getByText("شكرا لتقييمك")).toBeVisible({ timeout: 30_000 });
  await snap(page, "fhome-rated");

  // Sitter earnings = price_provider_net.
  const { data: m } = await db.from("bookings").select("price_provider_net").eq("id", bookingId).single();
  const net = Number(m!.price_provider_net);
  expect(net).toBeGreaterThan(0);
  await pro.page.goto("/pro/earnings");
  const row = pro.page.getByText(customer.fullName).first().locator("xpath=ancestor::*[contains(., 'ج.م')][1]");
  await expect(row, "the earnings list shows this visit").toBeVisible({ timeout: 30_000 });
  await expect(row, "with the server's price_provider_net").toContainText(money(net));
  await snap(pro.page, "fhome-sitter-earnings");
  // Admin confirms the InstaPay transfer after the visit.
  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/payments");
  // The receipts list is in the payments filter menu.
  await admin.page.getByRole("combobox", { name: "تصفية" }).selectOption("receipts_ready");
  await expect(admin.page).toHaveURL(/tab=receipts_ready/);
  // Find the receipt the way an admin does: search by the customer's name, wait for the results.
  await admin.page.getByRole("textbox", { name: "ابحث بالاسم أو رقم الحجز" }).fill(customer.fullName);
  await expect(admin.page.locator('[data-testid="payment-list"][aria-busy="false"]'), "the search results are loaded").toBeVisible({ timeout: 30_000 });
  const card = admin.page.getByRole("row").filter({ hasText: customer.fullName }).first();
  await expect(card, "the receipt is in the admin receipts list").toBeVisible({ timeout: 30_000 });
  await card.getByRole("button", { name: "تأكيد الاستلام" }).click();
  const confirm = admin.page.getByRole("dialog");
  await confirm.getByRole("button", { name: "تأكيد الاستلام", exact: true }).click();
  // It closes only after the server saved; closing the page earlier would cancel the request.
  await expect(confirm, "the confirmation is saved").toBeHidden({ timeout: 30_000 });
  await snap(admin.page, "ehome-admin-confirmed-instapay");
  await admin.context.close();
  await expect
    .poll(async () => (await db.from("payments").select("status").eq("booking_id", bookingId).order("created_at", { ascending: false }).limit(1).single()).data?.status, { timeout: 30_000 })
    .toBe("captured");
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByText("تم تأكيد الدفع").first(), "the customer sees the transfer confirmed").toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(money(shownTotal)).first()).toBeVisible();
  await snap(page, "ehome-customer-paid");

  await pro.context.close();
  await context.close();
});
