/**
 * Issue #1034: admin action buttons — DB assertions and corrected fixtures.
 */
import type { Browser } from "@playwright/test";
import ar from "../../src/lib/i18n/locales/ar";
import { test, expect, db, openAs, seed, authenticatedClient } from "./fixtures";
import { cleanupStack, seedProviderRequests, approvedProvider } from "./admin-helpers";
import {
  newCustomerAccount,
  openAsCustomer,
  creditWallet,
  requestLanguageLesson,
  tutorAccepts,
  bookingRow,
} from "./payments-helpers";
const bookingCode = (id: string) => `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

const CAIRO_JUNE_10_SESSION_START_MS = new Date("2026-06-10T07:00:00.000Z").getTime();
const CAIRO_JUNE_10_SESSION_END_MS = new Date("2026-06-10T08:00:00.000Z").getTime();

async function confirmReasonSheet(page: import("@playwright/test").Page, notes: string) {
  await page.getByRole("textbox").fill(notes);
  await page.getByRole("button", { name: "تأكيد" }).click();
}

async function lessonTakesPlace(bookingId: string) {
  const b = await bookingRow(bookingId);
  const dur = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
  const end = new Date(Date.now() - 20 * 60_000);
  const start = new Date(end.getTime() - dur);
  const moved = await db
    .from("bookings")
    .update({ start_at: start.toISOString(), end_at: end.toISOString() })
    .eq("id", bookingId);
  if (moved.error) throw new Error(`move lesson: ${moved.error.message}`);
  const at = (ms: number) => new Date(ms).toISOString();
  for (const participant of ["customer", "provider"]) {
    for (const [type, when] of [
      ["participant_joined", start.getTime() + 60_000],
      ["participant_left", end.getTime() - 60_000],
    ] as const) {
      const { error } = await db.rpc("apply_livekit_session_webhook_event", {
        p_event_id: `journey-1034-${bookingId}-${participant}-${type}`,
        p_booking_id: bookingId,
        p_event_type: type,
        p_participant: participant,
        p_event_at: at(when),
      });
      if (error) throw new Error(`livekit event: ${error.message}`);
    }
  }
  const resolved = await db.rpc("resolve_online_session_bookings");
  if (resolved.error) throw new Error(`resolve_online_session_bookings: ${resolved.error.message}`);
}

async function completedOnlineLesson(browser: Browser, accountSuffix: string) {
  const customer = await newCustomerAccount(accountSuffix);
  await creditWallet(customer.userId, 5000);
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  await page.goto(`/online/lessons/${bookingId}`);
  const pay = page.getByRole("heading", { name: "ادفع ثمن الحصة" });
  await expect(pay).toBeVisible({ timeout: 30_000 });
  await pay.locator("xpath=..").getByRole("button", { name: "تأكيد", exact: true }).click();
  await expect(pay).toHaveCount(0, { timeout: 30_000 });
  await context.close();
  await lessonTakesPlace(bookingId);
  await expect
    .poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 })
    .toBe("completed");
  return bookingId;
}

async function sumProviderDebitsForBooking(bookingId: string) {
  const { data } = await db
    .from("provider_ledger_entries")
    .select("amount")
    .eq("booking_id", bookingId)
    .eq("direction", "debit");
  return Number(data?.reduce((s, r) => s + Number(r.amount), 0) ?? 0);
}

test("partial session times save keeps arrival unchanged", async ({ browser }) => {
  test.setTimeout(180_000);
  const undo = cleanupStack();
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

  const startedLocal = "2026-06-10T10:00";
  const endedLocal = "2026-06-10T11:00";

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/bookings");
  const code = bookingCode(bookingId);
  await page.getByRole("searchbox", { name: "ابحث بالاسم أو رقم الحجز" }).fill(code);
  const item = page.getByTestId("admin-row").filter({ hasText: code });
  await expect(item).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByTestId("admin-row")).toHaveCount(1);
  await item.getByRole("button", { name: "التفاصيل", exact: true }).click();
  const panel = item.getByText(ar.admin.bookings.sessionTimes).locator("xpath=ancestor::div[1]");
  await panel.locator('input[type="datetime-local"]').nth(0).fill(startedLocal);
  await panel.locator('input[type="datetime-local"]').nth(1).fill(endedLocal);
  await panel
    .getByPlaceholder(ar.admin.bookings.sessionTimesReasonPlaceholder)
    .fill("تحديث أوقات الحصة من الدعم");
  const saveSessionTimes = panel.getByRole("button", {
    name: ar.admin.bookings.saveSessionTimes,
  });
  await expect(saveSessionTimes).toBeEnabled();
  await saveSessionTimes.click();
  await expect(
    page.locator("[data-sonner-toast]").getByText(ar.admin.bookings.sessionTimesUpdated),
  ).toBeVisible({ timeout: 30_000 });

  await expect
    .poll(async () => {
      const { data } = await db
        .from("bookings")
        .select("session_started_at, session_ended_at")
        .eq("id", bookingId)
        .single();
      if (!data?.session_started_at || !data?.session_ended_at) return false;
      return (
        new Date(data.session_started_at).getTime() === CAIRO_JUNE_10_SESSION_START_MS &&
        new Date(data.session_ended_at).getTime() === CAIRO_JUNE_10_SESSION_END_MS
      );
    })
    .toBe(true);
  const { data: stored } = await db
    .from("bookings")
    .select("arrival_confirmed_at, session_started_at, session_ended_at")
    .eq("id", bookingId)
    .single();
  expect(new Date(stored!.arrival_confirmed_at!).getTime()).toBe(new Date(arrival).getTime());
  expect(new Date(stored!.session_started_at!).getTime()).toBe(CAIRO_JUNE_10_SESSION_START_MS);
  expect(new Date(stored!.session_ended_at!).getTime()).toBe(CAIRO_JUNE_10_SESSION_END_MS);
  await admin.context.close();
  await undo.run();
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
  await expect
    .poll(async () => {
      const { data } = await db
        .from("provider_services")
        .select("status, rejection_reason")
        .eq("id", approved.serviceRequestId)
        .single();
      return data;
    })
    .toMatchObject({ status: "approved", rejection_reason: null });

  await page.goto(`/admin/service-request/${rejected.serviceRequestId}`);
  await page.getByPlaceholder(ar.adminReview.rejectServicePlaceholder).fill(rejectReason);
  await page.getByRole("button", { name: ar.adminReview.reject }).click();
  await expect(page.getByText(ar.adminServiceRequest.rejected)).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => {
      const { data } = await db
        .from("provider_services")
        .select("status, rejection_reason")
        .eq("id", rejected.serviceRequestId)
        .single();
      return data;
    })
    .toMatchObject({ status: "rejected" });
  const svcNo = await db
    .from("provider_services")
    .select("rejection_reason")
    .eq("id", rejected.serviceRequestId)
    .single();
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
  await expect
    .poll(async () => {
      const { data } = await db
        .from("provider_services")
        .select("price_override, pending_price_override, price_change_reason")
        .eq("id", ok.priceChangeId)
        .single();
      return data;
    })
    .toMatchObject({ pending_price_override: null, price_change_reason: null });
  const approvedRow = await db
    .from("provider_services")
    .select("price_override")
    .eq("id", ok.priceChangeId)
    .single();
  expect(Number(approvedRow.data?.price_override)).toBe(
    Number(pendingOk.data?.pending_price_override),
  );

  await page.goto(`/admin/price-change/${no.priceChangeId}?kind=in_person`);
  await page.getByPlaceholder(/سبب الرفض/).fill(rejectReason);
  await page.getByRole("button", { name: ar.adminReview.reject }).click();
  await expect(page.getByText(ar.adminPriceChange.rejected)).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => {
      const { data } = await db
        .from("provider_services")
        .select("pending_price_override, price_change_reason")
        .eq("id", no.priceChangeId)
        .single();
      return data;
    })
    .toMatchObject({ pending_price_override: null });
  const rejectedRow = await db
    .from("provider_services")
    .select("price_change_reason")
    .eq("id", no.priceChangeId)
    .single();
  expect(rejectedRow.data?.price_change_reason).toContain(rejectReason);

  await admin.context.close();
});

test("online lesson issue resolve and reject", async ({ browser }) => {
  test.setTimeout(300_000);
  const undo = cleanupStack();
  const bookingId = seed.bookings.completed_lesson.bookingId;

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

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/online-lesson-issues");

  const resolveRow = page.getByTestId("admin-row").filter({
    hasText: "انقطع الصوت أثناء الحصة — اختبار الإغلاق",
  });
  await expect(resolveRow).toHaveCount(1, { timeout: 30_000 });
  await resolveRow.getByRole("button", { name: ar.admin.onlineLessonIssues.resolve }).click();
  await confirmReasonSheet(page, resolveNotes);
  await expect(resolveRow).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => {
      const { data } = await db
        .from("online_lesson_issue_reports")
        .select("status, admin_notes")
        .eq("id", resolveIssue.data!.id)
        .single();
      return data;
    })
    .toMatchObject({ status: "resolved", admin_notes: resolveNotes });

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
  await expect(rejectRow).toHaveCount(1, { timeout: 30_000 });
  await rejectRow.getByRole("button", { name: ar.admin.onlineLessonIssues.reject }).click();
  await confirmReasonSheet(page, rejectNotes);
  await expect(rejectRow).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => {
      const { data } = await db
        .from("online_lesson_issue_reports")
        .select("status, admin_notes")
        .eq("id", rejectIssue.data!.id)
        .single();
      return data;
    })
    .toMatchObject({ status: "rejected", admin_notes: rejectNotes });

  await admin.context.close();
  await undo.run();
});

test("online lesson issue uphold matches booking refund and tutor debit", async ({ browser }) => {
  test.setTimeout(360_000);
  const bookingId = await completedOnlineLesson(browser, `1034-uphold-${Date.now()}`);
  const bookingSnap = await db
    .from("bookings")
    .select("customer_id, price_total, price_provider_net")
    .eq("id", bookingId)
    .single();
  expect(bookingSnap.error, bookingSnap.error?.message).toBeNull();
  const booking = bookingSnap.data;
  expect(booking).toBeTruthy();

  const termsRes = await db.rpc("admin_booking_refund_terms", { p_booking_id: bookingId });
  expect(termsRes.error).toBeNull();
  const terms = termsRes.data as Record<string, unknown>;
  const expectedRefund = Number(terms.max_refundable);
  const priceTotal = Number(booking!.price_total);
  const priceProviderNet = Number(booking!.price_provider_net);
  if (expectedRefund !== priceTotal) {
    throw new Error(
      `UPHOLD_ECONOMICS: max_refundable=${expectedRefund} price_total=${priceTotal} booking=${bookingId}`,
    );
  }

  const shareRows = await db
    .from("provider_ledger_entries")
    .select("amount")
    .eq("booking_id", bookingId)
    .eq("kind", "online_provider_share")
    .eq("direction", "credit");
  expect(shareRows.error).toBeNull();
  const tutorShareCredited =
    shareRows.data?.reduce((s, r) => s + Number(r.amount), 0) ?? 0;
  if (tutorShareCredited !== priceProviderNet) {
    throw new Error(
      `UPHOLD_ECONOMICS: tutor_share=${tutorShareCredited} price_provider_net=${priceProviderNet} booking=${bookingId}`,
    );
  }
  const expectedDebit = Math.min(expectedRefund, tutorShareCredited);

  const upholdIssue = await db
    .from("online_lesson_issue_reports")
    .insert({
      booking_id: bookingId,
      reported_by: booking!.customer_id,
      reporter_role: "customer",
      category: "behavior",
      description: "الحصة لم تتحقق — اختبار التأييد المعزول",
    })
    .select("id")
    .single();
  expect(upholdIssue.error).toBeNull();

  const walletBefore = Number(
    (
      await db.rpc("customer_wallet_balance_internal", {
        p_customer_id: booking!.customer_id,
      })
    ).data,
  );
  const ledgerBefore = await sumProviderDebitsForBooking(bookingId);

  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/online-lesson-issues");
  const upholdRow = page.getByTestId("admin-row").filter({
    hasText: "الحصة لم تتحقق — اختبار التأييد المعزول",
  });
  await expect(upholdRow).toHaveCount(1, { timeout: 30_000 });
  await upholdRow.getByRole("button", { name: ar.admin.onlineLessonIssues.uphold }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("#uphold-amount")).toBeVisible({ timeout: 30_000 });
  const refundInput = await dialog.locator("#uphold-amount").inputValue();
  expect(Number(refundInput)).toBe(expectedRefund);
  await dialog.locator("#uphold-notes").fill("تأييد البلاغ بعد مراجعة السجل");
  await dialog.getByRole("button", { name: /تأكيد: رد/ }).click();
  await expect(upholdRow).toHaveCount(0, { timeout: 30_000 });

  await expect
    .poll(async () => {
      const { data } = await db
        .from("online_lesson_issue_reports")
        .select("status")
        .eq("id", upholdIssue.data!.id)
        .single();
      return data?.status;
    })
    .toBe("resolved");

  const { data: upheldSnapshot } = await db
    .from("online_lesson_issue_reports")
    .select("refund_amount, provider_debit_amount")
    .eq("id", upholdIssue.data!.id)
    .single();
  expect(upheldSnapshot).toBeTruthy();

  const refundAmount = Number(upheldSnapshot!.refund_amount);
  const providerDebit = Number(upheldSnapshot!.provider_debit_amount);
  expect(refundAmount).toBe(expectedRefund);
  expect(providerDebit).toBe(expectedDebit);
  expect(refundAmount).toBeLessThanOrEqual(priceTotal);

  const walletAfter = Number(
    (
      await db.rpc("customer_wallet_balance_internal", {
        p_customer_id: booking!.customer_id,
      })
    ).data,
  );
  expect(walletAfter - walletBefore).toBe(refundAmount);

  const walletEntry = await db
    .from("customer_wallet_entries")
    .select("amount")
    .eq("booking_id", bookingId)
    .eq("direction", "credit")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  expect(Number(walletEntry.data?.amount)).toBe(refundAmount);

  const ledgerAfter = await sumProviderDebitsForBooking(bookingId);
  expect(ledgerAfter - ledgerBefore).toBe(providerDebit);

  await admin.context.close();
});

test("student link revoke", async ({ browser }) => {
  test.setTimeout(120_000);
  const undo = cleanupStack();
  const customer = await newCustomerAccount("1034-link");
  const link = await db
    .from("student_parent_links")
    .insert({
      student_id: customer.userId,
      requested_parent_phone: "+201111111111",
      parent_email: "parent-1034@famy-local-ci.test",
      status: "linked",
      decided_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  expect(link.error).toBeNull();
  undo.add(() => db.from("student_parent_links").delete().eq("id", link.data!.id));

  const admin = await openAs(browser, "admin");
  await admin.page.goto("/admin/student-links");
  const row = admin.page.getByTestId("admin-row").filter({ hasText: customer.fullName });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await row.getByRole("button", { name: ar.admin.studentLinks.revoke }).click();
  await confirmReasonSheet(admin.page, "طلب ولي الأمر إلغاء الربط");
  await expect(
    admin.page.locator("[data-sonner-toast]").getByText(ar.admin.studentLinks.revokeSuccess),
  ).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => {
      const { data } = await db
        .from("student_parent_links")
        .select("status, revoked_by")
        .eq("id", link.data!.id)
        .single();
      return data;
    })
    .toMatchObject({ status: "revoked", revoked_by: "admin" });
  await admin.context.close();
  await undo.run();
});

test("ugc report resolve, dismiss, and hide review closes report", async ({ browser }) => {
  test.setTimeout(240_000);
  const undo = cleanupStack();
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

  const hideLessonBookingId = await completedOnlineLesson(browser, `1034-ugc-hide-${Date.now()}`);
  const lesson = await db
    .from("bookings")
    .select("customer_id, provider_id")
    .eq("id", hideLessonBookingId)
    .single();
  expect(lesson.error).toBeNull();
  const reviewRow = await db
    .from("reviews")
    .insert({
      booking_id: hideLessonBookingId,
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
      booking_id: hideLessonBookingId,
      reported_by: lesson.data!.customer_id,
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
  await expect(resolveRow).toHaveCount(1, { timeout: 30_000 });
  await resolveRow.getByRole("button", { name: ar.admin.reportsUgc.resolve }).click();
  await confirmReasonSheet(page, resolveNotes);
  await expect
    .poll(async () => {
      const { data } = await db
        .from("ugc_reports")
        .select("status, admin_notes")
        .eq("id", resolveReport.data!.id)
        .single();
      return data;
    })
    .toMatchObject({ status: "resolved", admin_notes: resolveNotes });

  const dismissRow = page.getByTestId("admin-row").filter({ hasText: "بلاغ للرفض — اختبار 1034" });
  await expect(dismissRow).toHaveCount(1, { timeout: 30_000 });
  await dismissRow.getByRole("button", { name: ar.admin.reportsUgc.dismiss }).click();
  await confirmReasonSheet(page, dismissNotes);
  await expect
    .poll(async () => {
      const { data } = await db
        .from("ugc_reports")
        .select("status, admin_notes")
        .eq("id", dismissReport.data!.id)
        .single();
      return data;
    })
    .toMatchObject({ status: "dismissed", admin_notes: dismissNotes });

  const hideRow = page
    .getByTestId("admin-row")
    .filter({ hasText: "محتوى مسيء في التقييم — اختبار 1034" });
  await expect(hideRow).toHaveCount(1, { timeout: 30_000 });
  await hideRow.getByRole("button", { name: ar.admin.reportsUgc.hideReview }).click();
  await confirmReasonSheet(page, hideNotes);
  await expect
    .poll(async () => {
      const { data } = await db
        .from("ugc_reports")
        .select("status, admin_notes")
        .eq("id", hideReport.data!.id)
        .single();
      return data;
    })
    .toMatchObject({ status: "resolved", admin_notes: hideNotes });
  await expect
    .poll(
      async () => {
        const { data } = await db
          .from("reviews")
          .select("moderation_hidden_at")
          .eq("id", reviewRow.data!.id)
          .single();
        return data?.moderation_hidden_at;
      },
      { timeout: 30_000 },
    )
    .toBeTruthy();

  await admin.context.close();
  await undo.run();
});

test("provider incident close and chat unblock", async ({ browser }) => {
  test.setTimeout(180_000);
  const undo = cleanupStack();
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
  const { data: customerProfile } = await db
    .from("profiles")
    .select("full_name")
    .eq("id", seed.users.customer)
    .single();
  expect(customerProfile?.full_name).toBeTruthy();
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
  await expect(incidentRow).toHaveCount(1, { timeout: 30_000 });
  await incidentRow.getByRole("button", { name: ar.admin.reportsUgc.dismissIncident }).click();
  await confirmReasonSheet(page, incidentNotes);
  await expect(incidentRow).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => {
      const { data } = await db
        .from("provider_incidents")
        .select("status, resolution")
        .eq("id", incident.data!.id)
        .single();
      return data;
    })
    .toMatchObject({
      status: "dismissed",
      resolution: incidentNotes,
    });

  await page.getByRole("button", { name: new RegExp(`^${ar.admin.reportsUgc.tabBlocks}`) }).click();
  const blockRowUi = page
    .getByTestId("admin-row")
    .filter({ hasText: customerProfile!.full_name! });
  await expect(blockRowUi).toHaveCount(1, { timeout: 30_000 });
  const unblockNotes = "رفع الحظر بعد المراجعة";
  await blockRowUi.getByRole("button", { name: ar.admin.reportsUgc.unblock }).click();
  await confirmReasonSheet(page, unblockNotes);
  await expect(blockRowUi).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => {
      const { data } = await db.from("chat_user_blocks").select("id").eq("id", blockId).maybeSingle();
      return data;
    })
    .toBeNull();

  await admin.context.close();
  await undo.run();
});

test("finance: record provider cash received", async ({ browser }) => {
  test.setTimeout(240_000);
  const undo = cleanupStack();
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
  await expect(page.getByText(ar.admin.finance.providersTitle)).toBeVisible({ timeout: 30_000 });
  const row = page
    .getByRole("row")
    .filter({ hasText: account.fullName })
    .filter({ has: page.getByRole("button", { name: ar.admin.finance.recordReceived }) });
  await expect(row).toHaveCount(1, { timeout: 90_000 });
  await row.getByRole("button", { name: ar.admin.finance.recordReceived }).click();
  const accountSheet = page.getByRole("dialog").filter({ hasText: account.fullName });
  await expect(accountSheet).toBeVisible({ timeout: 30_000 });
  await accountSheet.getByRole("button", { name: ar.wallet.admin.actionReceive }).click();
  await accountSheet.locator('input[inputmode="decimal"]').fill("150");
  await accountSheet.getByPlaceholder(ar.wallet.admin.referencePlaceholder).fill("تحويل بنكي 1034");
  await accountSheet.getByRole("button", { name: ar.wallet.admin.review }).click();
  const confirmSheet = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("button", { name: ar.wallet.admin.confirmReceiveButton }) });
  await confirmSheet.getByRole("button", { name: ar.wallet.admin.confirmReceiveButton }).click();
  await expect(
    page.locator("[data-sonner-toast]").getByText(ar.wallet.admin.saved),
  ).toBeVisible({ timeout: 30_000 });

  await expect
    .poll(async () => {
      const { data } = await db
        .from("provider_ledger_entries")
        .select("amount, direction, note")
        .eq("provider_id", providerId)
        .ilike("note", "%1034%")
        .order("created_at", { ascending: false });
      return data?.some((e) => e.direction === "credit" && Number(e.amount) === 150);
    })
    .toBe(true);

  await admin.context.close();
  await undo.run();
});
