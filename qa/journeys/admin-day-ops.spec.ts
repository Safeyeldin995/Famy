/**
 * Admin day, operations part: on the real admin screens the admin resolves a
 * complaint (dispute) and a no-show report and opens a booking by its code.
 * For each action: the confirm text, what the admin sees next, and that the
 * list and the sidebar badge change without a reload.
 *
 * Setup without a product UI: the bookings in dispute / no-show and the two
 * reports are written straight to the local database (a copy of the seeded
 * completed lesson, moved to the past, for a fresh customer).
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { test, expect, db, openAs, seed, snap } from "./fixtures";
import { newCustomerAccount } from "./payments-helpers";

const code = (id: string) => `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/**
 * A past booking in dispute or no-show has no app path (a booking cannot be made
 * in the past), so the seeded completed lesson is copied in SQL with triggers off,
 * as qa/local-ci/seed.sql does for its own past bookings. Loopback database only.
 */
async function copyBooking(customerId: string, status: "disputed" | "no_show", daysAgo: number) {
  const child = await db.from("family_members").select("id").eq("customer_id", customerId).single();
  if (child.error) throw child.error;
  const id = randomUUID();
  const start = Date.now() - daysAgo * 86_400_000;
  const changes = JSON.stringify({
    id,
    customer_id: customerId,
    family_member_id: child.data.id,
    status,
    start_at: new Date(start).toISOString(),
    end_at: new Date(start + 3_600_000).toISOString(),
  });
  // Every value is generated here (uuids, a status, two timestamps): nothing to escape.
  const sql = `SET session_replication_role = replica;
    INSERT INTO public.bookings
    SELECT (jsonb_populate_record(b, '${changes}'::jsonb)).*
    FROM public.bookings b WHERE b.id = '${seed.bookings.completed_lesson.bookingId}';`;
  execFileSync("psql", [
    "--no-psqlrc",
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    process.env.LOCAL_DB_URL!,
    "-c",
    sql,
  ]);
  return id;
}

/** The count on «الشكاوى» in the sidebar. */
async function complaintsBadge(page: Page) {
  const badge = page
    .getByRole("navigation")
    .getByRole("link", { name: /^الشكاوى/ })
    .first()
    .locator("[data-admin-badge]");
  const [text] = await badge.allInnerTexts();
  return text ? Number(text.replace(/,/g, "")) : 0;
}

/** Resolve one open report from its tab, with the confirm sheet checked. */
async function resolveReport(
  page: Page,
  opts: {
    tab: RegExp;
    bookingId: string;
    customerName: string;
    outcome: "مكتمل: تمت الخدمة" | "ملغي: لم تتم الخدمة";
    outcomeText: string;
    done: string;
    shot: string;
  },
) {
  await page.goto("/admin/cases");
  const tab = page.getByRole("button", { name: opts.tab });
  await expect(tab).toBeVisible({ timeout: 30_000 });
  await tab.click();
  const item = page.getByTestId("admin-row").filter({ hasText: code(opts.bookingId) });
  await expect(item).toHaveCount(1, { timeout: 30_000 });
  await expect.poll(() => complaintsBadge(page)).toBeGreaterThan(0);
  const badgeBefore = await complaintsBadge(page);
  const tabBefore = Number((await tab.innerText()).match(/(\d+)\s*$/)![1]);

  await item.getByRole("button", { name: "عرض التفاصيل" }).click();
  await item.getByRole("textbox", { name: "ملاحظات الإدارة" }).fill("تمت مراجعة البلاغ مع الطرفين");
  await item.getByRole("button", { name: "نتيجة الحجز عند الإغلاق" }).click();
  await page.getByRole("dialog").getByRole("button", { name: opts.outcome }).click();
  await item.getByRole("button", { name: "حل", exact: true }).click();

  const confirm = page.getByRole("dialog", { name: "تأكيد حل الحالة؟" });
  await expect(confirm).toContainText(opts.customerName);
  await expect(confirm).toContainText(opts.outcomeText);
  await expect(confirm).toContainText("لا يمكن التراجع بعد التأكيد");
  await snap(page, `${opts.shot}-confirm`);
  await confirm.getByRole("button", { name: "إغلاق البلاغ كمحلول" }).click();

  await expect(page.locator("[data-sonner-toast]").getByText(opts.done)).toBeVisible({
    timeout: 30_000,
  });
  // Same page, no reload: the open list, its tab count and the sidebar badge follow.
  await expect(item).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => Number((await tab.innerText()).match(/(\d+)\s*$/)![1]))
    .toBe(tabBefore - 1);
  await expect.poll(() => complaintsBadge(page), { timeout: 30_000 }).toBe(badgeBefore - 1);
  await snap(page, `${opts.shot}-after`);
}

test("resolve a complaint: confirm, toast, list and badge", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await newCustomerAccount("ops-dispute");
  const bookingId = await copyBooking(customer.userId, "disputed", 40);
  const report = await db.from("disputes").insert({
    booking_id: bookingId,
    opened_by: customer.userId,
    opened_by_role: "customer",
    previous_status: "completed",
    reason: "لم تكتمل الخدمة",
    description: "انتهت الحصة قبل موعدها بكثير",
  });
  expect(report.error).toBeNull();

  const admin = await openAs(browser, "admin");
  await resolveReport(admin.page, {
    tab: /^النزاعات \d+$/,
    bookingId,
    customerName: customer.fullName,
    outcome: "ملغي: لم تتم الخدمة",
    outcomeText: "ملغي: يسترد العميل المبلغ حسب سياسة الإلغاء",
    done: "تم حل النزاع",
    shot: "ops-dispute",
  });
  const { data } = await db.from("disputes").select("status").eq("booking_id", bookingId).single();
  expect(data?.status).toBe("resolved");
  await admin.context.close();
});

test("resolve a no-show: confirm, toast, list and badge", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await newCustomerAccount("ops-noshow");
  const bookingId = await copyBooking(customer.userId, "no_show", 41);
  const report = await db.from("no_show_reports").insert({
    booking_id: bookingId,
    reported_by: customer.userId,
    reporter_role: "customer",
    reported_party: "provider",
    previous_status: "confirmed",
    reason: "لم يحضر المدرس في الموعد",
  });
  expect(report.error).toBeNull();

  const admin = await openAs(browser, "admin");
  await resolveReport(admin.page, {
    tab: /^بلاغات عدم الحضور \d+$/,
    bookingId,
    customerName: customer.fullName,
    outcome: "مكتمل: تمت الخدمة",
    outcomeText: "مكتمل: يحصل مقدم الخدمة على حقه",
    done: "تم حل بلاغ عدم الحضور",
    shot: "ops-noshow",
  });
  const { data } = await db
    .from("no_show_reports")
    .select("status")
    .eq("booking_id", bookingId)
    .single();
  expect(data?.status).toBe("resolved");
  await admin.context.close();
});

test("open a booking found by its booking code", async ({ browser }) => {
  test.setTimeout(120_000);
  const bookingId = seed.bookings.completed_lesson.bookingId;
  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/bookings");
  await page.getByRole("searchbox", { name: "ابحث بالاسم أو رقم الحجز" }).fill(code(bookingId));
  const item = page.getByTestId("admin-row").filter({ hasText: code(bookingId) });
  await expect(item).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByTestId("admin-row")).toHaveCount(1);
  await item.getByRole("button", { name: "التفاصيل", exact: true }).click();
  await expect(item.getByRole("region", { name: "المبالغ" })).toBeVisible({ timeout: 30_000 });
  await expect(item.getByText("مراحل الحجز")).toBeVisible();
  await snap(page, "ops-booking-by-code");
  await item.getByRole("button", { name: "إخفاء التفاصيل" }).click();
  await expect(item.getByRole("region", { name: "المبالغ" })).toHaveCount(0);
  await admin.context.close();
});
