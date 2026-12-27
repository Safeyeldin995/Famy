/**
 * Issue #1034: admin action buttons — DB assertions and corrected fixtures.
 */
import ar from "../../src/lib/i18n/locales/ar";
import { test, expect, db, openAs, seed, authenticatedClient } from "./fixtures";
import { cleanupStack, seedProviderRequests, approvedProvider } from "./admin-helpers";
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
  const before = await db
    .from("bookings")
    .select("arrival_confirmed_at, session_started_at, session_ended_at")
    .eq("id", bookingId)
    .single();
  expect(before.error).toBeNull();
  undo.add(() => db.from("bookings").update(before.data!).eq("id", bookingId));

  const arrival = before.data!.arrival_confirmed_at ?? new Date().toISOString();
  await db
    .from("bookings")
    .update({
      arrival_confirmed_at: arrival,
      session_started_at: null,
      session_ended_at: null,
    })
    .eq("id", bookingId);

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/bookings");
  await page
    .getByRole("searchbox", { name: "ابحث بالاسم أو رقم الحجز" })
    .fill(`#${bookingId.replace(/-/g, "").slice(0, 6).toUpperCase()}`);
  const item = page.getByTestId("admin-row").first();
  await item.getByRole("button", { name: "التفاصيل", exact: true }).click();
  const panel = item.getByText(ar.admin.bookings.sessionTimes).locator("xpath=ancestor::div[1]");
  await panel.locator('input[type="datetime-local"]').nth(0).fill("2026-06-10T10:00");
  await panel.locator('input[type="datetime-local"]').nth(1).fill("2026-06-10T11:00");
  await item
    .getByPlaceholder(ar.admin.bookings.statusReasonPlaceholder)
    .fill("تحديث أوقات الحصة من الدعم");
  await panel.getByRole("button", { name: ar.admin.bookings.saveSessionTimes }).click();
  await expect(
    page.locator("[data-sonner-toast]").getByText(ar.admin.bookings.sessionTimesUpdated),
  ).toBeVisible({ timeout: 30_000 });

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
  const rejectReason = "الخدمة خارج نطاق التغطية الحالي";
  const admin = await openAs(browser, "admin");
  const { page } = admin;

  await page.goto(`/admin/service-request/${approved.serviceRequestId}`);
  await page.getByRole("button", { name: ar.adminReview.approve }).click();
  await expect(page.getByText(ar.adminServiceRequest.approved)).toBeVisible({ timeout: 30_000 });
  const svcOk = await db
    .from("provider_services")
    .select("status, rejection_reason")
    .eq("id", approved.serviceRequestId)
    .single();
  expect(svcOk.data).toMatchObject({ status: "approved", rejection_reason: null });

  await page.goto(`/admin/service-request/${rejected.serviceRequestId}`);
  await page.getByPlaceholder(/سبب الرفض/).fill(rejectReason);
  await page.getByRole("button", { name: ar.adminReview.reject }).click();
  await expect(page.getByText(ar.adminServiceRequest.rejected)).toBeVisible({ timeout: 30_000 });
  const svcNo = await db
    .from("provider_services")
    .select("status, rejection_reason")
    .eq("id", rejected.serviceRequestId)
    .single();
  expect(svcNo.data?.status).toBe("rejected");
  expect(svcNo.data?.rejection_reason).toContain(rejectReason);

  await admin.context.close();
});

test("price change approve and reject", async ({ browser }) => {
  test.setTimeout(300_000);
  const ok = await seedProviderRequests("1034-price-ok");
  const no = await seedProviderRequests("1034-price-no");
  const rejectReason = "السعر المطلوب أعلى من حدود المنصة";
  const pendingOk = await db
    .from("provider_services")
    .select("pending_price_override")
    .eq("id", ok.priceChangeId)
    .single();
  const admin = await openAs(browser, "admin");
  const { page } = admin;

  await page.goto(`/admin/price-change/${ok.priceChangeId}?kind=in_person`);
  await page.getByRole("button", { name: ar.adminReview.approve }).click();
  await expect(page.getByText(ar.adminPriceChange.approved)).toBeVisible({ timeout: 30_000 });
  const approvedRow = await db
    .from("provider_services")
    .select("price_override, pending_price_override, price_change_reason")
    .eq("id", ok.priceChangeId)
    .single();
  expect(Number(approvedRow.data?.price_override)).toBe(
    Number(pendingOk.data?.pending_price_override),
  );
  expect(approvedRow.data?.pending_price_override).toBeNull();
  expect(approvedRow.data?.price_change_reason).toBeNull();

  await page.goto(`/admin/price-change/${no.priceChangeId}?kind=in_person`);
  await page.getByPlaceholder(/سبب الرفض/).fill(rejectReason);
  await page.getByRole("button", { name: ar.adminReview.reject }).click();
  await expect(page.getByText(ar.adminPriceChange.rejected)).toBeVisible({ timeout: 30_000 });
  const rejectedRow = await db
    .from("provider_services")
    .select("pending_price_override, price_change_reason")
    .eq("id", no.priceChangeId)
    .single();
  expect(rejectedRow.data?.pending_price_override).toBeNull();
  expect(rejectedRow.data?.price_change_reason).toContain(rejectReason);

  await admin.context.close();
});

test("online lesson issue resolve, reject, and uphold", async ({ browser }) => {
  test.setTimeout(300_000);
  const bookingId = seed.bookings.completed_lesson.bookingId;
  const { data: booking } = await db
    .from("bookings")
    .select("customer_id, provider_id, price_provider_net")
    .eq("id", bookingId)
    .single();
  expect(Number(booking!.price_provider_net)).toBeGreaterThan(0);

  const resolveNotes = "راجعنا السجل وأبقينا حق المدرس";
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

  const walletBefore = Number(
    (
      await db.rpc("customer_wallet_balance_internal", {
        p_customer_id: booking!.customer_id,
      })
    ).data,
  );
  const ledgerBefore = Number(
    (
      await db
        .from("provider_ledger_entries")
        .select("amount")
        .eq("booking_id", bookingId)
        .eq("direction", "debit")
    ).data?.reduce((s, r) => s + Number(r.amount), 0) ?? 0,
  );

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/online-lesson-issues");

  const resolveRow = page.getByTestId("admin-row").filter({
    hasText: "انقطع الصوت أثناء الحصة — اختبار الإغلاق",
  });
  await resolveRow.getByRole("button", { name: ar.admin.onlineLessonIssues.resolve }).click();
  await confirmReasonSheet(page, resolveNotes);
  await expect(resolveRow).toHaveCount(0, { timeout: 30_000 });
  const resolved = await db
    .from("online_lesson_issue_reports")
    .select("status, admin_notes")
    .eq("id", resolveIssue.data!.id)
    .single();
  expect(resolved.data).toMatchObject({ status: "resolved", admin_notes: resolveNotes });

  const rejectNotes = "تأخر العميل ولم يستحق تعويضا";
  const rejectIssue = await db
    .from("online_lesson_issue_reports")
    .insert({
      booking_id: bookingId,
      reported_by: seed.users.tutor,
      reporter_role: "provider",
      category: "absence",
      description: "العميل تأخر عن الحصة — اختبار الرفض",
    })
    .select("id")
    .single();
  expect(rejectIssue.error).toBeNull();
  undo.add(() => db.from("online_lesson_issue_reports").delete().eq("id", rejectIssue.data!.id));
  await page.reload();

  const rejectRow = page.getByTestId("admin-row").filter({
    hasText: "العميل تأخر عن الحصة — اختبار الرفض",
  });
  await rejectRow.getByRole("button", { name: ar.admin.onlineLessonIssues.reject }).click();
  await confirmReasonSheet(page, rejectNotes);
  await expect(rejectRow).toHaveCount(0, { timeout: 30_000 });
  const rejected = await db
    .from("online_lesson_issue_reports")
    .select("status, admin_notes")
    .eq("id", rejectIssue.data!.id)
    .single();
  expect(rejected.data).toMatchObject({ status: "rejected", admin_notes: rejectNotes });

  const upholdIssue = await db
    .from("online_lesson_issue_reports")
    .insert({
      booking_id: bookingId,
      reported_by: seed.users.customer,
      reporter_role: "customer",
      category: "behavior",
      description: "الحصة لم تتحقق — اختبار التأييد",
    })
    .select("id")
    .single();
  expect(upholdIssue.error).toBeNull();
  undo.add(() => db.from("online_lesson_issue_reports").delete().eq("id", upholdIssue.data!.id));

  const preview = await authenticatedClient("admin").rpc("admin_online_lesson_uphold_preview", {
    p_id: upholdIssue.data!.id,
  });
  expect(preview.error).toBeNull();
  const p = preview.data as Record<string, unknown>;
  const refundAmount = Number(p.max_refundable);
  expect(refundAmount).toBeGreaterThan(0);
  await page.reload();

  const upholdRow = page.getByTestId("admin-row").filter({
    hasText: "الحصة لم تتحقق — اختبار التأييد",
  });
  await upholdRow.getByRole("button", { name: ar.admin.onlineLessonIssues.uphold }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("تأييد البلاغ بعد مراجعة السجل");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /تأييد البلاغ/ })
    .click();
  await expect(upholdRow).toHaveCount(0, { timeout: 30_000 });

  const upheld = await db
    .from("online_lesson_issue_reports")
    .select("status, outcome, refund_amount, provider_debit_amount")
    .eq("id", upholdIssue.data!.id)
    .single();
  expect(upheld.data?.status).toBe("resolved");
  expect(Number(upheld.data?.refund_amount)).toBeCloseTo(refundAmount, 2);
  const providerDebit = Number(upheld.data?.provider_debit_amount);
  expect(providerDebit).toBeGreaterThan(0);
  expect(providerDebit).toBeLessThanOrEqual(Number(booking!.price_provider_net));

  const walletAfter = Number(
    (
      await db.rpc("customer_wallet_balance_internal", {
        p_customer_id: booking!.customer_id,
      })
    ).data,
  );
  expect(walletAfter - walletBefore).toBeCloseTo(refundAmount, 2);

  const walletEntry = await db
    .from("customer_wallet_entries")
    .select("amount")
    .eq("booking_id", bookingId)
    .eq("direction", "credit")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  expect(Number(walletEntry.data?.amount)).toBeCloseTo(refundAmount, 2);

  const ledgerAfter = Number(
    (
      await db
        .from("provider_ledger_entries")
        .select("amount")
        .eq("booking_id", bookingId)
        .eq("direction", "debit")
    ).data?.reduce((s, r) => s + Number(r.amount), 0) ?? 0,
  );
  expect(ledgerAfter - ledgerBefore).toBeCloseTo(providerDebit, 2);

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
  await row.getByRole("button", { name: ar.admin.studentLinks.revoke }).click();
  await confirmReasonSheet(admin.page, "طلب ولي الأمر إلغاء الربط");
  await expect(
    admin.page.locator("[data-sonner-toast]").getByText(ar.admin.studentLinks.revokeSuccess),
  ).toBeVisible({ timeout: 30_000 });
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

  const resolveNotes = "راجعنا المحادثة وأغلقنا البلاغ";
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

  const dismissNotes = "لا مخالفة واضحة";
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
  const lesson = await db
    .from("bookings")
    .select("customer_id, provider_id")
    .eq("id", lessonBookingId)
    .single();
  const reviewRow = await db
    .from("reviews")
    .insert({
      booking_id: lessonBookingId,
      customer_id: lesson.data!.customer_id,
      provider_id: lesson.data!.provider_id,
      rating: 2,
      comment: "تقييم اختبار 1034",
    })
    .select("id")
    .single();
  expect(reviewRow.error).toBeNull();
  undo.add(() => db.from("reviews").delete().eq("id", reviewRow.data!.id));

  const hideNotes = "التقييم يخالف سياسة المنصة";
  const hideReport = await db
    .from("ugc_reports")
    .insert({
      subject_type: "review",
      review_id: reviewRow.data!.id,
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
  await resolveRow.getByRole("button", { name: ar.admin.reportsUgc.resolve }).click();
  await confirmReasonSheet(page, resolveNotes);
  const resolvedUgc = await db
    .from("ugc_reports")
    .select("status, admin_notes")
    .eq("id", resolveReport.data!.id)
    .single();
  expect(resolvedUgc.data).toMatchObject({ status: "resolved", admin_notes: resolveNotes });

  const dismissRow = page.getByTestId("admin-row").filter({ hasText: "بلاغ للرفض — اختبار 1034" });
  await dismissRow.getByRole("button", { name: ar.admin.reportsUgc.dismiss }).click();
  await confirmReasonSheet(page, dismissNotes);
  const dismissedUgc = await db
    .from("ugc_reports")
    .select("status, admin_notes")
    .eq("id", dismissReport.data!.id)
    .single();
  expect(dismissedUgc.data).toMatchObject({ status: "dismissed", admin_notes: dismissNotes });

  const hideRow = page
    .getByTestId("admin-row")
    .filter({ hasText: "محتوى مسيء في التقييم — اختبار 1034" });
  await hideRow.getByRole("button", { name: ar.admin.reportsUgc.hideReview }).click();
  await confirmReasonSheet(page, hideNotes);
  const closed = await db
    .from("ugc_reports")
    .select("status, admin_notes")
    .eq("id", hideReport.data!.id)
    .single();
  expect(closed.data).toMatchObject({ status: "resolved", admin_notes: hideNotes });
  const hiddenReview = await db
    .from("reviews")
    .select("deleted_at")
    .eq("id", reviewRow.data!.id)
    .single();
  expect(hiddenReview.data?.deleted_at).toBeTruthy();

  await admin.context.close();
});

test("provider incident close and chat unblock", async ({ browser }) => {
  test.setTimeout(180_000);
  const incidentNotes = "تحققنا ولا إجراء إضافي";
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
  const conv = await db
    .from("conversations")
    .select("id, hidden_at")
    .eq("booking_id", bookingId)
    .single();
  const hiddenBefore = conv.data!.hidden_at;
  const block = await authenticatedClient("customer").rpc("block_chat_conversation", {
    p_conversation_id: conv.data!.id,
  });
  expect(block.error).toBeNull();
  const blockId = block.data as string;
  undo.add(async () => {
    await db.from("chat_user_blocks").delete().eq("id", blockId);
    await db.from("conversations").update({ hidden_at: hiddenBefore }).eq("id", conv.data!.id);
  });

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/reports-ugc");
  await page.getByRole("button", { name: new RegExp(ar.admin.reportsUgc.tabIncidents) }).click();
  const incidentRow = page
    .getByText("بلاغ سلوك — اختبار 1034")
    .locator("xpath=ancestor::*[@data-testid='admin-row']");
  await incidentRow.getByRole("button", { name: ar.admin.reportsUgc.dismissIncident }).click();
  await confirmReasonSheet(page, incidentNotes);
  await expect(incidentRow).toHaveCount(0, { timeout: 30_000 });
  const closedIncident = await db
    .from("provider_incidents")
    .select("status, admin_notes")
    .eq("id", incident.data!.id)
    .single();
  expect(closedIncident.data).toMatchObject({
    status: "dismissed",
    resolution: incidentNotes,
  });

  await page.getByRole("button", { name: new RegExp(`^${ar.admin.reportsUgc.tabBlocks}`) }).click();
  const blockRowUi = page.getByTestId("admin-row").first();
  const unblockNotes = "رفع الحظر بعد المراجعة";
  await blockRowUi.getByRole("button", { name: ar.admin.reportsUgc.unblock }).click();
  await confirmReasonSheet(page, unblockNotes);
  await expect(blockRowUi).toHaveCount(0, { timeout: 30_000 });
  const blockGone = await db.from("chat_user_blocks").select("id").eq("id", blockId).maybeSingle();
  expect(blockGone.data).toBeNull();

  await admin.context.close();
});

test("finance: record provider cash received", async ({ browser }) => {
  test.setTimeout(240_000);
  const { providerId, account } = await approvedProvider("1034-cash");
  const debit = await db.from("provider_ledger_entries").insert({
    provider_id: providerId,
    kind: "adjustment",
    direction: "debit",
    amount: 150,
    note: "QA cash debt 1034",
  });
  expect(debit.error).toBeNull();
  undo.add(() =>
    db
      .from("provider_ledger_entries")
      .delete()
      .eq("provider_id", providerId)
      .ilike("note", "QA cash debt 1034%"),
  );

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/finance");
  const row = page.getByTestId("admin-row").filter({ hasText: account.fullName });
  await row.getByRole("button", { name: ar.admin.finance.recordReceived }).click();
  await page.getByRole("button", { name: ar.wallet.admin.actionReceive }).click();
  await page.getByRole("dialog").locator('input[inputmode="decimal"]').fill("150");
  await page
    .getByRole("dialog")
    .getByPlaceholder(ar.wallet.admin.referencePlaceholder)
    .fill("تحويل بنكي 1034");
  await page.getByRole("button", { name: ar.wallet.admin.review }).click();
  await page.getByRole("button", { name: ar.wallet.admin.confirmReceiveButton }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toBeVisible({ timeout: 30_000 });

  const entries = await db
    .from("provider_ledger_entries")
    .select("amount, direction, note")
    .eq("provider_id", providerId)
    .ilike("note", "%1034%")
    .order("created_at", { ascending: false });
  expect(entries.data?.some((e) => e.direction === "credit" && Number(e.amount) === 150)).toBe(
    true,
  );

  await admin.context.close();
});
