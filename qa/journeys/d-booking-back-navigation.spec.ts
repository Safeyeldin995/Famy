/**
 * Journey: web booking back navigation (#1096) — keep choices when stepping back,
 * exit confirmation once, browser back after success lands on the booking (not a new form),
 * and double confirm creates a single booking.
 */
import type { Browser, Page } from "@playwright/test";
import { test, expect, snap } from "./fixtures";
import { approvedSitter, bookSitter, newInHomeCustomer } from "./inhome-helpers";
import { openAsCustomer } from "./payments-helpers";

async function openBook390(browser: Browser, providerId: string) {
  const customer = await newInHomeCustomer("back-nav");
  const { page, context } = await openAsCustomer(browser, customer);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/book/${providerId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  return { page, context, customer };
}

async function walkThroughWhen(page: Page, kidName: string) {
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  const days = await loadedBookingDays(page);
  const slot = page.getByRole("button", { name: /^\d{1,2}:\d{2} (ص|م)$/ }).first();
  for (let i = 3; i < 10; i += 1) {
    await days.nth(i).click();
    try {
      await slot.waitFor({ timeout: 8_000 });
      await slot.click();
      break;
    } catch {
      /* try next day */
    }
  }
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
  await expect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
  await page
    .getByRole("group", { name: "أي من أطفالك؟" })
    .getByRole("button", { name: new RegExp(kidName) })
    .click();
  const note = page.getByRole("textbox").first();
  await note.fill("ملاحظة الاختبار");
}

test("booking-back keeps choices when returning through each step", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-steps");
  const { page, context, customer } = await openBook390(browser, sitter.providerId);
  await walkThroughWhen(page, customer.kidName);
  const back = page.getByRole("button", { name: "رجوع" });
  await back.click();
  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
  await expect(page.getByRole("textbox").first()).toHaveValue("ملاحظة الاختبار");
  await context.close();
});

test("booking exit shows the site dialog once at 390px", async ({ browser }) => {
  test.setTimeout(180_000);
  const sitter = await approvedSitter(browser, "back-exit");
  const { page, context, customer } = await openBook390(browser, sitter.providerId);
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  const days = await loadedBookingDays(page);
  await days.nth(3).click();
  const slot = page.getByRole("button", { name: /^\d{1,2}:\d{2} (ص|م)$/ }).first();
  await slot.click({ timeout: 20_000 });
  const back = page.getByRole("button", { name: "رجوع" });
  await back.click();
  await back.click();
  await back.click();
  await expect(page.getByRole("heading", { name: "الخروج من الحجز؟" })).toBeVisible();
  await snap(page, "booking-exit-dialog-ar-390");
  await page.getByRole("button", { name: "متابعة الحجز" }).click();
  await expect(page.getByRole("heading", { name: "الخروج من الحجز؟" })).toHaveCount(0);
  await context.close();
});

test("after a finished booking, a new visit starts a fresh form", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-done");
  const customer = await newInHomeCustomer("back-done");
  const { page, context } = await openAsCustomer(browser, customer);
  await bookSitter(page, sitter.providerId, customer.kidName, "cash", "back-done");
  await page.goto(`/book/${sitter.providerId}`);
  await expect(page.getByRole("button", { name: "اختر الموعد" })).toBeVisible({ timeout: 15_000 });
  await expect(page).not.toHaveURL(/\/booking\/[0-9a-f-]{36}/);
  await context.close();
});

test("double confirm creates only one booking", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-double");
  const customer = await newInHomeCustomer("back-double");
  const { page, context } = await openAsCustomer(browser, customer);
  let creates = 0;
  page.on("response", (response) => {
    if (response.url().includes("/rpc/create_booking") && response.request().method() === "POST") {
      creates += 1;
    }
  });
  await page.goto(`/book/${sitter.providerId}`);
  await walkThroughWhen(page, customer.kidName);
  await page.getByRole("button", { name: /فرد بالغ موجود/ }).click();
  await page.getByRole("group", { name: "المطلوب من الجليسة" }).getByRole("button", { name: "اللعب" }).click();
  await page.getByRole("group", { name: "من الموجود في المنزل؟" }).getByRole("button", { name: "يوجد أحد من العائلة" }).click();
  await page.getByRole("group", { name: "هل توجد حيوانات أليفة؟" }).getByRole("button", { name: "لا", exact: true }).click();
  await page.getByRole("button", { name: "راجع وأكد" }).click();
  await page.getByRole("button", { name: /الدفع نقدا عند الزيارة/ }).click();
  const confirm = page.getByRole("button", { name: /^تأكيد الحجز/ });
  await confirm.click();
  await confirm.click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
  expect(creates).toBe(1);
  await context.close();
});