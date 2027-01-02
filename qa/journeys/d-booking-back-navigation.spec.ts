/**
 * Journey: web booking back navigation (#1096) — keep choices when stepping back,
 * exit confirmation once, a fresh visit after success does not reuse the old booking,
 * and double confirm creates a single booking.
 */
import type { Browser, Page } from "@playwright/test";
import { test, expect, snap, loadedBookingDays, db } from "./fixtures";
import { approvedSitter, bookSitter, newInHomeCustomer } from "./inhome-helpers";
import { openAsCustomer } from "./payments-helpers";

async function openBook390(browser: Browser, providerId: string) {
  const customer = await newInHomeCustomer("back-nav");
  const { page, context } = await openAsCustomer(browser, customer);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/book/${providerId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  return { page, context, customer };
}

/** Same day/slot picking as `bookSitter` in inhome-helpers.ts. */
async function pickWhenSlot(page: Page) {
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  const days = await loadedBookingDays(page);
  const slot = page.getByRole("button", { name: /^\d{1,2}:\d{2} (ص|م)$/ }).first();
  let picked = false;
  for (let i = 3; i < 12 && !picked; i += 1) {
    await days.nth(i).click();
    await expect(days.nth(i)).toHaveAttribute("aria-pressed", "true");
    try {
      await slot.waitFor({ timeout: 15_000 });
      await slot.click();
      picked = true;
    } catch {
      picked = false;
    }
  }
  if (!picked) throw new Error("the sitter has no free time in the days offered");
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
}

async function walkToWhereWhoWithNote(page: Page, kidName: string) {
  await pickWhenSlot(page);
  await expect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
  await page
    .getByRole("group", { name: "أي من أطفالك؟" })
    .getByRole("button", { name: new RegExp(kidName) })
    .click();
  await page.getByRole("textbox").first().fill("ملاحظة الاختبار");
}

async function completeBabysittingWhereWho(page: Page, kidName: string) {
  await walkToWhereWhoWithNote(page, kidName);
  await page.getByRole("button", { name: /فرد بالغ موجود/ }).click();
  await page
    .getByRole("group", { name: "المطلوب من الجليسة" })
    .getByRole("button", { name: "اللعب" })
    .click();
  await page
    .getByRole("group", { name: "من الموجود في المنزل؟" })
    .getByRole("button", { name: "يوجد أحد من العائلة" })
    .click();
  await page
    .getByRole("group", { name: "هل توجد حيوانات أليفة؟" })
    .getByRole("button", { name: "لا", exact: true })
    .click();
  await page.getByRole("button", { name: "راجع وأكد" }).click();
  await expect(page.getByRole("heading", { name: "راجع وأكد", level: 1 })).toBeVisible();
}

test("booking-back keeps choices when returning through each step", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-steps");
  const { page, context, customer } = await openBook390(browser, sitter.providerId);
  await walkToWhereWhoWithNote(page, customer.kidName);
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
  const { page, context } = await openBook390(browser, sitter.providerId);
  await pickWhenSlot(page);
  await expect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
  const back = page.getByRole("button", { name: "رجوع" });
  await back.click();
  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  await back.click();
  await expect(page.getByText("الخطوة 1 من 4")).toBeVisible();
  await back.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("الخروج من الحجز؟")).toBeVisible();
  await snap(page, "booking-exit-dialog-ar-390");
  await dialog.getByRole("button", { name: "متابعة الحجز" }).click();
  await expect(dialog).toHaveCount(0);
  await context.close();
});

test("reload on whereWho keeps every draft answer", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-reload-who");
  const { page, context, customer } = await openBook390(browser, sitter.providerId);
  await walkToWhereWhoWithNote(page, customer.kidName);
  await expect(page.getByRole("textbox").first()).toHaveValue("ملاحظة الاختبار");
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("textbox").first()).toHaveValue("ملاحظة الاختبار");
  await context.close();
});

test("reload on review keeps every draft answer", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-reload-review");
  const { page, context, customer } = await openBook390(browser, sitter.providerId);
  await completeBabysittingWhereWho(page, customer.kidName);
  await page.getByRole("button", { name: /الدفع نقدا عند الزيارة/ }).click();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "راجع وأكد", level: 1 })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("ملاحظة الاختبار")).toBeVisible();
  await context.close();
});

test("browser back after a booking never reopens the booking form", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-goback");
  const customer = await newInHomeCustomer("back-goback");
  const { page, context } = await openAsCustomer(browser, customer);
  await bookSitter(page, sitter.providerId, customer.kidName, "cash", "back-goback");
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/);
  for (let i = 0; i < 2; i += 1) {
    await page.goBack({ waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toHaveCount(0);
  }
  await context.close();
});

test("after a finished booking, a new visit starts a fresh form", async ({ browser }) => {
  test.setTimeout(240_000);
  const sitter = await approvedSitter(browser, "back-done");
  const customer = await newInHomeCustomer("back-done");
  const { page, context } = await openAsCustomer(browser, customer);
  await bookSitter(page, sitter.providerId, customer.kidName, "cash", "back-done");
  await page.goto(`/book/${sitter.providerId}`);
  await page.waitForLoadState("networkidle");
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
  await page.waitForLoadState("networkidle");
  await completeBabysittingWhereWho(page, customer.kidName);
  await page.getByRole("button", { name: /الدفع نقدا عند الزيارة/ }).click();
  const confirm = page.getByRole("button", { name: /^تأكيد الحجز/ });
  await confirm.evaluate((b) => {
    b.click();
    b.click();
  });
  await page.waitForURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
  expect(creates).toBe(1);
  const { count, error } = await db
    .from("bookings")
    .select("*", { count: "exact", head: true })
    .eq("customer_id", customer.userId);
  expect(error).toBeNull();
  expect(count).toBe(1);
  await context.close();
});
