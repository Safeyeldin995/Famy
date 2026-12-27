/**
 * Issue #1034: press admin action buttons that had no dedicated browser test before.
 * Runs on the local CI stack (see qa/journeys/fixtures.ts).
 */
import { test, expect, db, openAs, seed } from "./fixtures";
import { cleanupStack, seedProviderRequests } from "./admin-helpers";
import { newCustomerAccount } from "./payments-helpers";

test.describe.configure({ mode: "serial" });

const undo = cleanupStack();
test.afterAll(async () => undo.run());

async function confirmReasonSheet(page: import("@playwright/test").Page, notes: string) {
  await page.getByRole("textbox").fill(notes);
  await page.getByRole("button", { name: "تأكيد" }).click();
}

test("partial session times save keeps arrival unchanged", async ({ browser }) => {
  test.setTimeout(180_000);
  const bookingId = seed.bookings.completed_lesson.bookingId;
  const arrival = "2026-06-10T08:00:00.000Z";
  const before = await db
    .from("bookings")
    .update({
      arrival_confirmed_at: arrival,
      session_started_at: null,
      session_ended_at: null,
    })
    .eq("id", bookingId)
    .select("arrival_confirmed_at")
    .single();
  expect(before.error).toBeNull();
  undo.add(async () => {
    await db
      .from("bookings")
      .update({
        arrival_confirmed_at: arrival,
        session_started_at: null,
        session_ended_at: null,
      })
      .eq("id", bookingId);
  });

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/bookings");
  await page
    .getByRole("searchbox", { name: "ابحث بالاسم أو رقم الحجز" })
    .fill(`#${bookingId.replace(/-/g, "").slice(0, 6).toUpperCase()}`);
  const item = page.getByTestId("admin-row").first();
  await item.getByRole("button", { name: "التفاصيل", exact: true }).click();
  const panel = item.getByText("أوقات الحصة المسجلة").locator("xpath=ancestor::div[1]");
  await panel.locator('input[type="datetime-local"]').nth(0).fill("2026-06-10T10:00");
  await panel.locator('input[type="datetime-local"]').nth(1).fill("2026-06-10T11:00");
  await item.getByPlaceholder("سبب التغيير مطلوب").fill("تحديث أوقات الحصة من الدعم");
  await panel.getByRole("button", { name: "حفظ أوقات الحصة" }).click();
  await expect(page.locator("[data-sonner-toast]").getByText("تم تحديث أوقات الحصة")).toBeVisible({
    timeout: 30_000,
  });

  const { data: stored } = await db
    .from("bookings")
    .select("arrival_confirmed_at, session_started_at, session_ended_at")
    .eq("id", bookingId)
    .single();
  expect(stored!.arrival_confirmed_at).toBe(arrival);
  expect(stored!.session_started_at).toBeTruthy();
  expect(stored!.session_ended_at).toBeTruthy();
  await admin.context.close();
});

test("service request approve and reject", async ({ browser }) => {
  test.setTimeout(300_000);
  const approved = await seedProviderRequests("1034-svc-ok");
  const rejected = await seedProviderRequests("1034-svc-no");
  const admin = await openAs(browser, "admin");
  const { page } = admin;

  await page.goto(`/admin/service-request/${approved.serviceRequestId}`);
  await page.getByRole("button", { name: "موافقة" }).click();
  await expect(page.getByText("تمت الموافقة على الطلب")).toBeVisible({ timeout: 30_000 });
  const svcOk = await db
    .from("provider_services")
    .select("status")
    .eq("id", approved.serviceRequestId)
    .single();
  expect(svcOk.data?.status).toBe("approved");

  await page.goto(`/admin/service-request/${rejected.serviceRequestId}`);
  await page.getByPlaceholder(/سبب الرفض/).fill("الخدمة خارج نطاق التغطية الحالي");
  await page.getByRole("button", { name: "رفض" }).click();
  await expect(page.getByText("تم رفض الطلب")).toBeVisible({ timeout: 30_000 });
  const svcNo = await db
    .from("provider_services")
    .select("status")
    .eq("id", rejected.serviceRequestId)
    .single();
  expect(svcNo.data?.status).toBe("rejected");

  await admin.context.close();
});

test("price change approve and reject", async ({ browser }) => {
  test.setTimeout(300_000);
  const ok = await seedProviderRequests("1034-price-ok");
  const no = await seedProviderRequests("1034-price-no");
  const admin = await openAs(browser, "admin");
  const { page } = admin;

  await page.goto(`/admin/price-change/${ok.priceChangeId}?kind=in_person`);
  await page.getByRole("button", { name: "موافقة" }).click();
  await expect(page.getByText("تمت الموافقة على تغيير السعر")).toBeVisible({ timeout: 30_000 });

  await page.goto(`/admin/price-change/${no.priceChangeId}?kind=in_person`);
  await page.getByPlaceholder(/سبب الرفض/).fill("السعر المطلوب أعلى من حدود المنصة");
  await page.getByRole("button", { name: "رفض" }).click();
  await expect(page.getByText("تم رفض طلب تغيير السعر")).toBeVisible({ timeout: 30_000 });
  const price = await db
    .from("provider_services")
    .select("pending_price_override")
    .eq("id", no.priceChangeId)
    .single();
  expect(price.data?.pending_price_override).toBeNull();

  await admin.context.close();
});

test("online lesson issue resolve, reject, and uphold", async ({ browser }) => {
  test.setTimeout(300_000);
  const bookingId = seed.bookings.completed_lesson.bookingId;
  const { data: booking } = await db
    .from("bookings")
    .select("customer_id, price_provider_net")
    .eq("id", bookingId)
    .single();
  expect(booking!.price_provider_net).not.toBeNull();
  expect(Number(booking!.price_provider_net)).toBeGreaterThan(0);

  const resolveIssue = await db
    .from("online_lesson_issue_reports")
    .insert({
      booking_id: bookingId,
      reported_by: seed.users.customer,
      reporter_role: "customer",
      category: "connection",
      description: "انقطع الصوت أثناء الحصة — اختبار الإغلاق",
    })
    .select("id")
    .single();
  expect(resolveIssue.error).toBeNull();
  undo.add(() => db.from("online_lesson_issue_reports").delete().eq("id", resolveIssue.data!.id));

  const rejectIssue = await db
    .from("online_lesson_issue_reports")
    .insert({
      booking_id: bookingId,
      reported_by: seed.users.tutor,
      reporter_role: "provider",
      category: "other",
      description: "العميل تأخر عن الحصة — اختبار الرفض",
    })
    .select("id")
    .single();
  expect(rejectIssue.error).toBeNull();
  undo.add(() => db.from("online_lesson_issue_reports").delete().eq("id", rejectIssue.data!.id));

  const upholdIssue = await db
    .from("online_lesson_issue_reports")
    .insert({
      booking_id: bookingId,
      reported_by: seed.users.customer,
      reporter_role: "customer",
      category: "quality",
      description: "الحصة لم تتحقق — اختبار التأييد",
    })
    .select("id")
    .single();
  expect(upholdIssue.error).toBeNull();
  undo.add(() => db.from("online_lesson_issue_reports").delete().eq("id", upholdIssue.data!.id));

  const { data: customerWalletBefore } = await db.rpc("customer_wallet_balance_internal", {
    p_customer_id: booking!.customer_id,
  });

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/online-lesson-issues");

  const resolveRow = page.getByTestId("admin-row").filter({
    hasText: "انقطع الصوت أثناء الحصة — اختبار الإغلاق",
  });
  await resolveRow.getByRole("button", { name: "إغلاق: يحصل المدرس على حقه" }).click();
  await confirmReasonSheet(page, "راجعنا السجل وأبقينا حق المدرس");
  await expect(resolveRow).toHaveCount(0, { timeout: 30_000 });

  const rejectRow = page.getByTestId("admin-row").filter({
    hasText: "العميل تأخر عن الحصة — اختبار الرفض",
  });
  await rejectRow.getByRole("button", { name: "رفض: يحصل المدرس على حقه" }).click();
  await confirmReasonSheet(page, "تأخر العميل ولم يستحق تعويضا");
  await expect(rejectRow).toHaveCount(0, { timeout: 30_000 });

  const upholdRow = page.getByTestId("admin-row").filter({
    hasText: "الحصة لم تتحقق — اختبار التأييد",
  });
  await upholdRow
    .getByRole("button", { name: "تأييد: يسترد العميل المبلغ ويخصم من حق المدرس" })
    .click();
  await page.getByRole("dialog").getByRole("textbox").fill("تأييد البلاغ بعد مراجعة السجل");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /تأييد البلاغ/ })
    .click();
  await expect(upholdRow).toHaveCount(0, { timeout: 30_000 });

  const { data: customerWalletAfter } = await db.rpc("customer_wallet_balance_internal", {
    p_customer_id: booking!.customer_id,
  });
  expect(Number(customerWalletAfter)).toBeGreaterThan(Number(customerWalletBefore));

  await admin.context.close();
});

test("student link revoke", async ({ browser }) => {
  test.setTimeout(120_000);
  const customer = await newCustomerAccount("1034-link");
  const link = await db
    .from("student_parent_links")
    .insert({
      student_id: customer.userId,
      requested_parent_phone: "+201111111111",
      parent_email: "parent-1034@famy-local-ci.test",
      status: "active",
    })
    .select("id")
    .single();
  expect(link.error).toBeNull();
  undo.add(() => db.from("student_parent_links").delete().eq("id", link.data!.id));

  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/student-links");
  const row = admin.page.getByTestId("admin-row").filter({ hasText: customer.fullName });
  await row.getByRole("button", { name: "إلغاء الربط" }).click();
  await confirmReasonSheet(admin.page, "طلب ولي الأمر إلغاء الربط");
  await expect(admin.page.locator("[data-sonner-toast]").getByText("تم إلغاء الربط")).toBeVisible({
    timeout: 30_000,
  });
  const { data: stored } = await db
    .from("student_parent_links")
    .select("status")
    .eq("id", link.data!.id)
    .single();
  expect(stored?.status).toBe("revoked_by_admin");
  await admin.context.close();
});

test("ugc report resolve, dismiss, and hide review closes report", async ({ browser }) => {
  test.setTimeout(240_000);
  const bookingId = seed.bookings.upcoming_paid.bookingId;
  const conv = await db.from("conversations").select("id").eq("booking_id", bookingId).single();
  expect(conv.data?.id).toBeTruthy();

  const resolveReport = await db
    .from("ugc_reports")
    .insert({
      subject_type: "chat_thread",
      conversation_id: conv.data!.id,
      booking_id: bookingId,
      reported_by: seed.users.customer,
      reporter_role: "customer",
      reason: "harassment",
      detail: "بلاغ للحل — اختبار 1034",
    })
    .select("id")
    .single();
  expect(resolveReport.error).toBeNull();
  undo.add(() => db.from("ugc_reports").delete().eq("id", resolveReport.data!.id));

  const dismissReport = await db
    .from("ugc_reports")
    .insert({
      subject_type: "chat_thread",
      conversation_id: conv.data!.id,
      booking_id: bookingId,
      reported_by: seed.users.customer,
      reporter_role: "customer",
      reason: "spam",
      detail: "بلاغ للرفض — اختبار 1034",
    })
    .select("id")
    .single();
  expect(dismissReport.error).toBeNull();
  undo.add(() => db.from("ugc_reports").delete().eq("id", dismissReport.data!.id));

  const lessonBookingId = seed.bookings.completed_lesson.bookingId;
  const review = await db
    .from("reviews")
    .select("id")
    .eq("booking_id", lessonBookingId)
    .maybeSingle();
  expect(review.data?.id).toBeTruthy();
  const hideReport = await db
    .from("ugc_reports")
    .insert({
      subject_type: "review",
      review_id: review.data!.id,
      booking_id: lessonBookingId,
      reported_by: seed.users.customer,
      reporter_role: "customer",
      reason: "inappropriate",
      detail: "محتوى مسيء في التقييم — اختبار 1034",
    })
    .select("id")
    .single();
  expect(hideReport.error).toBeNull();
  undo.add(() => db.from("ugc_reports").delete().eq("id", hideReport.data!.id));

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/reports-ugc");

  const resolveRow = page.getByTestId("admin-row").filter({ hasText: "بلاغ للحل — اختبار 1034" });
  await resolveRow.getByRole("button", { name: "تم الحل" }).click();
  await confirmReasonSheet(page, "راجعنا المحادثة وأغلقنا البلاغ");
  await expect(page.locator("[data-sonner-toast]").getByText("تم حفظ التغيير")).toBeVisible({
    timeout: 30_000,
  });

  const dismissRow = page.getByTestId("admin-row").filter({ hasText: "بلاغ للرفض — اختبار 1034" });
  await dismissRow.getByRole("button", { name: "رفض البلاغ" }).click();
  await confirmReasonSheet(page, "لا مخالفة واضحة");

  const hideRow = page
    .getByTestId("admin-row")
    .filter({ hasText: "محتوى مسيء في التقييم — اختبار 1034" });
  await hideRow.getByRole("button", { name: "إخفاء التقييم" }).click();
  await confirmReasonSheet(page, "التقييم يخالف سياسة المنصة");
  await expect(page.locator("[data-sonner-toast]").getByText("تم حفظ التغيير")).toBeVisible({
    timeout: 30_000,
  });
  const { data: closed } = await db
    .from("ugc_reports")
    .select("status")
    .eq("id", hideReport.data!.id)
    .single();
  expect(closed?.status).toBe("resolved");

  await admin.context.close();
});

test("provider incident close and chat unblock", async ({ browser }) => {
  test.setTimeout(180_000);
  const incident = await db
    .from("provider_incidents")
    .insert({
      provider_id: seed.providerId,
      kind: "safety",
      severity: "medium",
      description: "بلاغ سلوك — اختبار 1034",
      status: "open",
    })
    .select("id")
    .single();
  expect(incident.error).toBeNull();
  undo.add(() => db.from("provider_incidents").delete().eq("id", incident.data!.id));

  const bookingId = seed.bookings.upcoming_paid.bookingId;
  const conv = await db.from("conversations").select("id").eq("booking_id", bookingId).single();
  const block = await db.rpc("block_chat_conversation", { p_conversation_id: conv.data!.id });
  expect(block.error).toBeNull();
  const blockRow = await db
    .from("chat_blocks")
    .select("id")
    .eq("conversation_id", conv.data!.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  expect(blockRow.data?.id).toBeTruthy();
  undo.add(() => db.from("chat_blocks").delete().eq("id", blockRow.data!.id));

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/reports-ugc");
  await page.getByRole("button", { name: /حالات مقدمي الخدمة/ }).click();
  const incidentRow = page
    .getByText("بلاغ سلوك — اختبار 1034")
    .locator("xpath=ancestor::*[@data-testid='admin-row']");
  await incidentRow.getByRole("button", { name: "إغلاق دون إجراء" }).click();
  await confirmReasonSheet(page, "تحققنا ولا إجراء إضافي");
  await expect(incidentRow).toHaveCount(0, { timeout: 30_000 });

  await page.getByRole("button", { name: /^الحظر/ }).click();
  const blockRowUi = page.getByTestId("admin-row").first();
  await blockRowUi.getByRole("button", { name: "فك الحظر" }).click();
  await confirmReasonSheet(page, "رفع الحظر بعد المراجعة");
  await expect(blockRowUi).toHaveCount(0, { timeout: 30_000 });

  await admin.context.close();
});
