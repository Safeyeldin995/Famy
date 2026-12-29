/**
 * Every sidebar badge equals the length of the list it opens, one test per badge.
 *
 * A sidebar item with several pages (طلبات الانضمام, الشكاوى) shows one number
 * for all of them, so its test opens each list the number counts and adds them up.
 * Each test first seeds at least one item, so no badge passes by being empty.
 */
import type { Page } from "@playwright/test";
import {
  test, expect, db, seed, newProviderAccount, submitInHomeAndTeachingApplication,
} from "./fixtures";
import { newCustomerAccount } from "./payments-helpers";
import {
  openAdmin, settle, cleanupStack, seedProviderRequests, seedUgcReport,
  seedLessonIssue, seedExpiringDocument, approvedProvider, seedSessionReview,
  seedPendingDocument, seedPendingTeachingGroup, seedPendingCertificate,
} from "./admin-helpers";

const undo = cleanupStack();
test.afterAll(() => undo.run());

const sidebar = (page: Page) => page.getByRole("complementary");

/** The number on a sidebar item; no badge means zero. */
async function badge(page: Page, item: string) {
  const link = sidebar(page).getByRole("link", { name: new RegExp(`^${item}( \\d+\\+?)?$`) });
  await expect(link).toBeVisible();
  const pill = link.locator("[data-admin-badge]");
  const [text] = await pill.allInnerTexts();
  return text ? Number(text) : 0;
}

type List = { url: string; rows?: string };

/** Opens each list and returns how many items it shows in total. */
async function listed(page: Page, lists: List[]) {
  let total = 0;
  for (const list of lists) {
    await page.goto(list.url);
    await settle(page);
    total += await page.getByRole("main").locator(list.rows ?? "[data-testid=admin-row]").filter({ visible: true }).count();
  }
  return total;
}

async function expectBadge(browser: import("@playwright/test").Browser, item: string, lists: List[]) {
  const { context, page } = await openAdmin(browser);
  await expect
    .poll(
      async () => {
        await page.goto("/admin");
        await settle(page);
        const shown = await badge(page, item);
        const rows = await listed(page, lists);
        return shown > 0 && shown === rows ? "equal" : `badge ${shown}, lists ${rows}`;
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .toBe("equal");
  await context.close();
}

const queue = (name: string) => ({ url: `/admin/providers?queue=${name}` });

test("badge «طلبات الانضمام» equals the applications and requests it counts", async ({ browser }) => {
  test.setTimeout(180_000);
  const account = await newProviderAccount("badge-join");
  const application = await submitInHomeAndTeachingApplication(account);
  // An applicant's certificate is reviewed with the application: counted here once, not again
  // under «شهادات للمراجعة».
  await seedPendingCertificate(undo, application.providerId, "شهادة مقدم جديد");
  await seedProviderRequests("badge-requests");
  await expectBadge(browser, "طلبات الانضمام", [
    queue("new_applications"),
    queue("resubmitted_applications"),
    { url: "/admin/service-requests" },
    { url: "/admin/price-change-requests" },
  ]);
  const { context, page } = await openAdmin(browser);
  await page.goto("/admin/providers?queue=pending_certificates");
  await settle(page);
  await expect(page.getByRole("main").getByText(account.fullName)).toHaveCount(0);
  await context.close();
});

/** The number on one page tab (the tab strip under the title); no badge means zero. */
async function tabBadge(page: Page, label: string) {
  const tab = page
    .getByRole("main")
    .getByRole("navigation", { name: "مقدمو الخدمة" })
    .getByRole("link", { name: new RegExp(`^${label}`) });
  await expect(tab).toBeVisible();
  const pill = tab.locator("[data-admin-badge]");
  const [text] = await pill.allInnerTexts();
  return text ? Number(text) : 0;
}

/** One tab under «مقدمو الخدمة»: its own count equals its own list. */
async function expectTabBadge(browser: import("@playwright/test").Browser, label: string, url: string) {
  const { context, page } = await openAdmin(browser);
  await expect
    .poll(
      async () => {
        await page.goto(url);
        await settle(page);
        const shown = await tabBadge(page, label);
        const rows = await page.getByRole("main").locator("[data-testid=admin-row]").filter({ visible: true }).count();
        return shown > 0 && shown === rows ? "equal" : `tab ${shown}, list ${rows}`;
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .toBe("equal");
  await context.close();
}

test("tab «مستندات للمراجعة» equals its documents, one row per document", async ({ browser }) => {
  test.setTimeout(150_000);
  // Two documents of one provider: the count is per document, so the list is too.
  await seedPendingDocument(undo);
  await seedPendingDocument(undo);
  await expectTabBadge(browser, "مستندات للمراجعة", queue("pending_documents").url);
});

test("tab «مواد للمراجعة» equals the tutors with a subject group waiting", async ({ browser }) => {
  test.setTimeout(240_000);
  await seedPendingTeachingGroup(undo);
  await expectTabBadge(browser, "مواد للمراجعة", queue("pending_teaching_groups").url);
});

test("tab «شهادات للمراجعة» equals the providers with a certificate waiting", async ({ browser }) => {
  test.setTimeout(150_000);
  await seedPendingCertificate(undo, seed.providerId, "شهادة الإسعافات الأولية");
  await expectTabBadge(browser, "شهادات للمراجعة", queue("pending_certificates").url);
});

test("badge «المدفوعات» equals the payments waiting for a decision", async ({ browser }) => {
  test.setTimeout(150_000);
  const paymentId = seed.bookings.completed_lesson.paymentId;
  const before = await db.from("payments").select("metadata").eq("id", paymentId).single();
  expect(before.error).toBeNull();
  const flagged = await db
    .from("payments")
    .update({ metadata: { ...(before.data!.metadata as object), needs_admin_review: true } })
    .eq("id", paymentId);
  expect(flagged.error).toBeNull();
  undo.add(() => db.from("payments").update({ metadata: before.data!.metadata }).eq("id", paymentId));
  await expectBadge(browser, "المدفوعات", [
    { url: "/admin/payments?tab=needs_action" },
    { url: "/admin/payments?tab=fee_payments", rows: "[data-testid=admin-fee-row]" },
  ]);
});

test("badge «الشكاوى» equals the open complaints, lesson problems and chat reports", async ({ browser }) => {
  test.setTimeout(150_000);
  const ticket = await db
    .from("support_tickets")
    .insert({
      user_id: seed.users.customer,
      opened_by_role: "customer",
      category: "app_issue",
      description: "لم تصلني رسالة تأكيد الحجز",
      subject: "لم تصلني رسالة التأكيد",
    })
    .select("id")
    .single();
  expect(ticket.error).toBeNull();
  undo.add(() => db.from("support_tickets").delete().eq("id", ticket.data!.id));
  await seedLessonIssue(undo);
  await seedUgcReport(undo);
  await expectBadge(browser, "الشكاوى", [
    { url: "/admin/cases" },
    { url: "/admin/online-lesson-issues" },
    { url: "/admin/reports-ugc" },
  ]);
});

test("badge «الحجوزات» equals the bookings and session reviews waiting", async ({ browser }) => {
  test.setTimeout(150_000);
  await seedSessionReview(undo);
  await expectBadge(browser, "الحجوزات", [
    { url: "/admin/bookings?statuses=disputed,no_show" },
    { url: "/admin/bookings?filter=lifecycle_attention" },
    { url: "/admin/bookings", rows: "[data-testid=admin-review-row]" },
  ]);
});

test("badge «مقدمو الخدمة» equals its expiring documents, new documents, subject groups and certificates", async ({ browser }) => {
  test.setTimeout(240_000);
  await seedExpiringDocument(undo);
  await seedPendingDocument(undo);
  await seedPendingTeachingGroup(undo);
  await seedPendingCertificate(undo, seed.providerId, "شهادة رعاية كبار السن");
  await expectBadge(browser, "مقدمو الخدمة", [
    { url: "/admin/documents-expiring" },
    queue("pending_documents"),
    queue("pending_teaching_groups"),
    queue("pending_certificates"),
  ]);
});

test("badge «العملاء» equals the flagged student links", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await newCustomerAccount("badge-link");
  const link = await db
    .from("student_parent_links")
    .insert({
      student_id: customer.userId,
      requested_parent_phone: "+201000000000",
      parent_email: "guardian@famy-local-ci.test",
      status: "flagged_not_my_child",
      decided_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  expect(link.error).toBeNull();
  undo.add(() => db.from("student_parent_links").delete().eq("id", link.data!.id));
  await expectBadge(browser, "العملاء", [
    { url: "/admin/student-links", rows: "[data-testid=admin-row][data-flagged]" },
  ]);
});

test("badge «المالية» equals the providers stopped at the cash limit", async ({ browser }) => {
  test.setTimeout(180_000);
  const { providerId } = await approvedProvider("badge-cash");
  // A large cash debt, well past any limit (ledger rows are permanent by design).
  const debt = await db.from("provider_ledger_entries").insert({
    provider_id: providerId,
    kind: "adjustment",
    direction: "debit",
    amount: 98765,
  });
  expect(debt.error).toBeNull();
  await expectBadge(browser, "المالية", [{ url: "/admin/finance", rows: "[data-testid=admin-cash-blocked]" }]);
});
