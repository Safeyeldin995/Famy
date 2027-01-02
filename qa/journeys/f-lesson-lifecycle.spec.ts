/**
 * Journey (f): an online lesson from request to completed, the customer's rating, and the
 * tutor's earnings for that lesson, on real routes as each person sees them.
 *
 *  f1 customer requests an English lesson (real /online/tutors flow), the tutor accepts on the
 *     lesson page, the customer pays from the wallet on the lesson page; the lesson takes place
 *     and is completed; both see «مكتملة»; the tutor's /pro/earnings shows this lesson with
 *     the server's price_provider_net, and net = lesson price - commission
 *     (the customer's service fee and VAT in price_total are not the tutor's).
 *  f2 the customer rates the completed lesson on its page; the rating and comment appear on
 *     the tutor's public page (/online/tutors/<id>).
 *
 * How the product completes an online lesson: there is no "mark done" button. The pg_cron job
 * resolve_online_session_bookings() (supabase/migrations/20261126190000_online_presence_poller.sql)
 * completes a confirmed lesson after it ends when both sides attended. Attendance comes from
 * LiveKit (webhook or presence poller), which is external and not part of the local stack.
 *
 * Setup without a product UI (service role, documented):
 *  - fresh customer + child and a wallet credit (payments-helpers.ts).
 *  - time passing: the lesson is moved so it ended 20 minutes ago (past the 15-minute grace).
 *  - attendance: apply_livekit_session_webhook_event, the RPC the LiveKit webhook calls, with
 *    participant_joined / participant_left for the customer and the tutor.
 *  - completion: resolve_online_session_bookings(), called as the scheduler calls it.
 * Nothing sets status = completed except that server function.
 */
import type { Browser } from "@playwright/test";
import { test, expect, snap, db } from "./fixtures";
import {
  newCustomerAccount, openAsCustomer, creditWallet, requestLanguageLesson, tutorAccepts,
  openAsLangTutor, bookingRow, money, type CustomerAccount,
} from "./payments-helpers";

async function paidLesson(browser: Browser, customer: CustomerAccount) {
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  await page.goto(`/online/lessons/${bookingId}`);
  const pay = page.getByRole("heading", { name: "ادفع ثمن الحصة" });
  await expect(pay).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await pay.locator("xpath=..").getByRole("button", { name: "تأكيد", exact: true }).click();
  await expect(pay).toHaveCount(0, { timeout: 30_000 });
  return { page, context, bookingId };
}

/** The lesson happened: moved into the past, both sides joined and left (see header). */
async function lessonTakesPlace(bookingId: string) {
  const b = await bookingRow(bookingId);
  const dur = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
  const end = new Date(Date.now() - 20 * 60_000);
  const start = new Date(end.getTime() - dur);
  const moved = await db.from("bookings").update({ start_at: start.toISOString(), end_at: end.toISOString() }).eq("id", bookingId);
  if (moved.error) throw new Error(`move lesson: ${moved.error.message}`);
  const at = (ms: number) => new Date(ms).toISOString();
  for (const participant of ["customer", "provider"]) {
    for (const [type, when] of [
      ["participant_joined", start.getTime() + 60_000],
      ["participant_left", end.getTime() - 60_000],
    ] as const) {
      const { error } = await db.rpc("apply_livekit_session_webhook_event", {
        p_event_id: `journey-f-${bookingId}-${participant}-${type}`,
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

test.describe.serial("f. online lesson lifecycle", () => {
  let customer: CustomerAccount;
  let bookingId: string;
  let providerId: string;

  test("f1. request, accept, pay, lesson happens, completed; tutor sees the net earnings", async ({ browser }) => {
    test.setTimeout(300_000);
    customer = await newCustomerAccount("f1");
    await creditWallet(customer.userId, 2000);
    const paid = await paidLesson(browser, customer);
    bookingId = paid.bookingId;
    expect((await bookingRow(bookingId)).status).toBe("confirmed");

    await lessonTakesPlace(bookingId);
    await expect.poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 }).toBe("completed");

    const { page, context } = paid;
    await page.goto(`/online/lessons/${bookingId}`);
    await expect(page.getByTestId("online-lesson-headline"), "the customer sees the lesson completed")
      .toHaveText("انتهت الحصة", { timeout: 30_000 });
    await snap(page, "f1-customer-lesson-completed");
    await context.close();

    const { data: money_, error } = await db
      .from("bookings")
      .select("provider_id, price_subtotal, price_extras_total, price_travel_fee, price_commission_amount, price_provider_net")
      .eq("id", bookingId)
      .single();
    if (error) throw error;
    providerId = money_.provider_id as string;
    const net = Number(money_.price_provider_net);
    expect(net, "the server stored the tutor's net").toBeGreaterThan(0);
    const lessonValue =
      Number(money_.price_subtotal) + Number(money_.price_extras_total ?? 0) + Number(money_.price_travel_fee ?? 0);
    expect(net, "net = lesson price - commission").toBeCloseTo(lessonValue - Number(money_.price_commission_amount), 2);

    const tutor = await openAsLangTutor(browser);
    await tutor.page.goto(`/online/lessons/${bookingId}`);
    await expect(tutor.page.getByTestId("online-lesson-headline"), "the tutor sees the lesson completed")
      .toHaveText("انتهت الحصة", { timeout: 30_000 });
    await tutor.page.goto("/pro/earnings");
    const row = tutor.page
      .getByText(customer.fullName)
      .first()
      .locator("xpath=ancestor::*[contains(., 'ج.م')][1]");
    await expect(row, "the earnings list shows this lesson").toBeVisible({ timeout: 30_000 });
    await expect(row, "with the server's price_provider_net").toContainText(money(net));
    await snap(tutor.page, "f1-tutor-earnings");
    await tutor.context.close();
  });

  test("f2. the customer rates the lesson; the rating shows on the tutor's public page", async ({ browser }) => {
    test.setTimeout(180_000);
    const comment = `حصة ممتازة ${bookingId.slice(0, 6)}`;
    const { page, context } = await openAsCustomer(browser, customer);
    await page.goto(`/online/lessons/${bookingId}`);
    const card = page.getByTestId("lesson-rating");
    await expect(card.getByText("تقييمك"), "a completed lesson offers a rating").toBeVisible({ timeout: 30_000 });
    await card.getByRole("button", { name: "5 من 5 نجوم" }).click();
    await card.locator("textarea").fill("مدرس شرموط");
    await card.getByRole("button", { name: "إرسال التقييم" }).click();
    await expect(page.getByText("في النص كلمات غير لائقة، عدله ثم أرسله")).toBeVisible();
    await card.locator("textarea").fill(comment);
    await card.getByRole("button", { name: "إرسال التقييم" }).click();
    await expect(card.getByText("شكرا لتقييمك")).toBeVisible({ timeout: 30_000 });
    await snap(page, "f2-customer-rated");
    const { data: review } = await db.from("reviews").select("rating, comment, provider_id").eq("booking_id", bookingId).single();
    expect(review).toMatchObject({ rating: 5, comment, provider_id: providerId });

    await page.goto(`/online/tutors/${providerId}`);
    await expect(page.getByText(comment), "the public page shows the new review").toBeVisible({ timeout: 30_000 });
    await snap(page, "f2-public-page-review");
    await context.close();
  });
});
