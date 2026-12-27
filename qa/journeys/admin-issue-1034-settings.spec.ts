/**
 * Issue #1034: admin settings/money buttons exercised in CI journeys.
 */
import ar from "../../src/lib/i18n/locales/ar";
import { test, expect, db, openAs, jpegFile } from "./fixtures";
import { approvedSitter, bookSitter, newInHomeCustomer, sitterAccepts } from "./inhome-helpers";
import { openAsCustomer } from "./payments-helpers";

const t = ar.admin.cancellationReasons;
const pm = ar.admin.paymentMethods;

test("cancellation reason: create, edit, deactivate", async ({ browser }) => {
  test.setTimeout(180_000);
  const code = `qa_1034_${Date.now()}`;
  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/cancellation-reasons");
  await page.getByRole("button", { name: t.newReason }).click();
  await page.getByLabel(t.code).fill(code);
  await page.getByLabel(t.nameEn).fill("QA 1034 reason");
  await page.getByLabel(t.nameAr).fill("سبب اختبار 1034");
  await page.getByRole("button", { name: t.createReason }).click();
  await expect(page.getByText("QA 1034 reason")).toBeVisible();

  const row = page.getByRole("listitem").filter({ hasText: code });
  await row.getByRole("button", { name: ar.common.edit }).click();
  const editRow = page.locator(`input[value="${code}"]`).locator("xpath=ancestor::li[1]");
  await editRow.getByLabel(t.nameEn).fill("QA 1034 reason edited");
  await editRow.getByRole("button", { name: ar.common.save }).click();
  await expect(row).toContainText("QA 1034 reason edited");

  await row.getByRole("button", { name: t.deactivate }).click();
  await page
    .getByRole("dialog", { name: t.deactivateConfirmTitle })
    .getByRole("button", { name: t.deactivate })
    .click();
  await expect(row.getByText(t.inactive)).toBeVisible();
  const { data } = await db
    .from("cancellation_reasons")
    .select("name_en, is_active")
    .eq("code", code)
    .single();
  expect(data).toMatchObject({ name_en: "QA 1034 reason edited", is_active: false });
  await db.from("cancellation_reasons").delete().eq("code", code);
  await admin.context.close();
});

test("payment method: set default then restore previous default", async ({ browser }) => {
  test.setTimeout(180_000);
  const { data: before } = await db.from("payment_methods").select("id, code, is_default");
  expect(before?.length).toBeGreaterThan(0);
  const oldDefault = before!.find((r) => r.is_default)!;
  const suffix = Date.now();
  const code = `qa_pm_1034_${suffix}`;
  const insert = await db
    .from("payment_methods")
    .insert({
      code,
      name_en: `QA 1034 pm ${suffix}`,
      name_ar: `طريقة 1034 ${suffix}`,
      is_active: true,
      is_default: false,
      display_order: 9999,
    })
    .select("id")
    .single();
  expect(insert.error).toBeNull();

  try {
    const admin = await openAs(browser, "admin");
    const { page } = admin;
    await page.goto("/admin/payment-methods");
    const row = page.getByRole("row").filter({ hasText: code });
    await row.getByRole("button", { name: pm.setDefault }).click();
    const dialog = page.getByRole("dialog", { name: pm.setDefaultConfirmTitle });
    await dialog.getByRole("button", { name: pm.setDefault }).click();
    const { data: after } = await db
      .from("payment_methods")
      .select("is_default")
      .eq("code", code)
      .single();
    expect(after?.is_default).toBe(true);

    const oldRow = page.getByRole("row").filter({ hasText: oldDefault.code });
    await oldRow.getByRole("button", { name: pm.setDefault }).click();
    await page.getByRole("dialog").getByRole("button", { name: pm.setDefault }).click();
    const { data: restored } = await db
      .from("payment_methods")
      .select("is_default")
      .eq("id", oldDefault.id)
      .single();
    expect(restored?.is_default).toBe(true);
    await admin.context.close();
  } finally {
    await db.from("payment_methods").delete().eq("code", code);
    await db.from("payment_methods").update({ is_default: false }).neq("id", oldDefault.id);
    await db.from("payment_methods").update({ is_default: true }).eq("id", oldDefault.id);
  }
});

test("payments: confirm InstaPay receipt after customer upload", async ({ browser }) => {
  test.setTimeout(360_000);
  const sitter = await approvedSitter(browser, "1034-rcpt");
  const customer = await newInHomeCustomer("1034-rcpt");
  const { page, context } = await openAsCustomer(browser, customer);
  const { bookingId, shownTotal } = await bookSitter(
    page,
    sitter.providerId,
    customer.kidName,
    "instapay",
    "1034-rcpt",
  );
  const pro = await sitterAccepts(browser, sitter.account, bookingId);
  await pro.context.close();
  await page.goto(`/booking/${bookingId}`);
  await page.locator("input[type=file]").first().setInputFiles(jpegFile("receipt.jpg"));
  await expect(page.getByText("تم رفع الإيصال وبانتظار مراجعة فامي").first()).toBeVisible({
    timeout: 30_000,
  });
  await context.close();

  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/payments");
  await admin.page
    .getByRole("textbox", { name: "ابحث بالاسم أو رقم الحجز" })
    .fill(customer.fullName);
  await expect(admin.page.locator('[data-testid="payment-list"][aria-busy="false"]')).toBeVisible({
    timeout: 30_000,
  });
  const row = admin.page.getByRole("row").filter({ hasText: customer.fullName });
  await row.getByRole("button", { name: "تأكيد الاستلام" }).click();
  const sheet = admin.page.getByRole("dialog");
  await sheet.getByRole("button", { name: "تأكيد الاستلام", exact: true }).click();
  await expect(admin.page.locator("[data-sonner-toast]").getByText("تم الحفظ").first()).toBeVisible(
    {
      timeout: 30_000,
    },
  );
  const pay = await db
    .from("payments")
    .select("status, metadata")
    .eq("booking_id", bookingId)
    .single();
  expect(pay.data?.status).toBe("captured");
  await admin.context.close();
  expect(shownTotal).toBeGreaterThan(0);
});
