/**
 * Journeys d-home and e-home (cash): a customer books an IN-HOME visit through the real
 * /book/<providerId> flow (hourly babysitting with the provider-priced sitter at 250 ج.م/h,
 * 4 hours, child picker, saved address, time), the total on the review screen equals the
 * server's bookings.price_total, and the booking page shows the same total. Paying cash:
 * the customer sees the cash state, the sitter sees how much cash to collect.
 *
 * Known red (kept red on purpose): e-home cash. The sitter's booking page shows «قيمة الحجز»
 * (the subtotal, 1,000 ج.م) and «الدفع نقدا عند الزيارة» but never the cash amount the
 * customer hands over (price_total, 1,165 ج.م with service fee and VAT):
 * src/pages/pro.booking.id.tsx (bookingValue card + PaymentBlock viewer="provider").
 *
 * Setup without a product UI (see inhome-helpers.ts header): the sitter's application
 * RPCs (approval and working hours go through the real admin and /pro screens), and a
 * fresh customer with a saved address and a baby in the sitter's age group.
 */
import { test, expect, db, snap, openAsProvider } from "./fixtures";
import { openAsCustomer, money } from "./payments-helpers";
import { approvedSitter, newInHomeCustomer, bookSitter, sitterAccepts, SITTER_HOURLY } from "./inhome-helpers";

async function bookCash(
  browser: import("@playwright/test").Browser,
  label: string,
  home: "alone" | "family_present" = "family_present",
) {
  const sitter = await approvedSitter(browser, label);
  const customer = await newInHomeCustomer(label);
  const { page, context } = await openAsCustomer(browser, customer);
  const booked = await bookSitter(page, sitter.providerId, customer.kidName, "cash", label, home);
  return { sitter, customer, page, context, ...booked };
}

test("d-home. in-home babysitting: review total = server total = booking page total; cash shown", async ({ browser }) => {
  test.setTimeout(240_000);
  const { sitter, page, context, bookingId, shownTotal } = await bookCash(browser, "dhome");
  const { data: b, error } = await db
    .from("bookings")
    .select("status, service_mode, price_subtotal, price_total, provider_id")
    .eq("id", bookingId)
    .single();
  expect(error).toBeNull();
  expect(b).toMatchObject({ status: "pending", provider_id: sitter.providerId });
  expect(Number(b!.price_subtotal), "4 hours at the sitter's 250 ج.م/h").toBe(SITTER_HOURLY * 4);
  expect(Number(b!.price_total), "the total on the review screen is the server total").toBe(shownTotal);
  await expect(page.getByText(money(shownTotal)).first(), "booking page total").toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/نقد/).first(), "the customer sees cash as the payment").toBeVisible();
  await snap(page, "dhome-booking-page-cash");
  const { data: pay } = await db.from("payments").select("payment_method_type").eq("booking_id", bookingId);
  expect(pay?.map((p) => p.payment_method_type)).toContain("cash");
  await context.close();
});

test("d-home alone. cameras show on the form, review, and provider request", async ({ browser }) => {
  test.setTimeout(240_000);
  const { sitter, page, context, bookingId } = await bookCash(browser, "dhome-alone", "alone");
  const cameraLine = "كاميرات مراقبة تعمل في أماكن الأطفال";
  await expect(page.getByText(cameraLine)).toBeVisible();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await snap(page, "dhome-alone-customer-booking");
  const pro = await openAsProvider(browser, sitter.account);
  await pro.page.goto(`/pro/booking/${bookingId}`);
  await expect(pro.page.getByTestId("pro-babysitting-details")).toBeVisible({ timeout: 30_000 });
  await expect(pro.page.getByText(cameraLine)).toBeVisible();
  await snap(pro.page, "dhome-alone-provider-pending");
  await pro.context.close();
  await context.close();
});

test("d-home what-if. the sitter sees the parent babysitting answers before accepting", async ({ browser }) => {
  test.setTimeout(240_000);
  const { sitter, page, context, bookingId } = await bookCash(browser, "dhome-wi");
  const pro = await openAsProvider(browser, sitter.account);
  await pro.page.goto(`/pro/booking/${bookingId}`);
  await expect(pro.page.getByTestId("pro-babysitting-details")).toBeVisible({ timeout: 30_000 });
  await expect(pro.page.getByText("اللعب")).toBeVisible();
  await expect(pro.page.getByText("يوجد شخص بالغ من العائلة")).toBeVisible();
  await snap(pro.page, "dhome-wi-provider-pending-details");
  await pro.context.close();
  await context.close();
});

test("e-home cash. the sitter sees the cash amount the customer will hand over", async ({ browser }) => {
  test.setTimeout(240_000);
  const { sitter, page, context, bookingId, shownTotal } = await bookCash(browser, "ehcash");
  const pro = await sitterAccepts(browser, sitter.account, bookingId);
  await pro.page.reload();
  await expect(pro.page.getByText(/نقد/).first(), "the sitter sees a cash visit").toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByText(/نقد/).first(), "customer: cash at the visit").toBeVisible({ timeout: 30_000 });
  await snap(page, "ehome-cash-customer-confirmed");
  await pro.page.getByText("تفاصيل الدفع", { exact: true }).click();
  await snap(pro.page, "ehome-cash-provider");
  await expect(pro.page.getByText(money(shownTotal)).first(), "the sitter sees the cash amount to collect").toBeVisible();
  await pro.context.close();
  await context.close();
});
