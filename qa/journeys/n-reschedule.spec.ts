/**
 * Journey (n): the customer moves an online lesson to one of the tutor's free slots (D6).
 *
 * Real routes only. The customer requests an English lesson with the seeded languages
 * tutor (journey d3), the tutor accepts it, then on /online/lessons/<id>:
 *  - the customer opens «طلب موعد آخر», sees the tutor's free slots in Cairo time
 *    (no free-text time box), picks one and sends the request;
 *  - the tutor opens the same lesson page and taps «قبول»;
 *  - the customer's lesson page shows the new time.
 * n2 runs the same flow for a customer with a saved home address (online slots must
 * still be looked up as online).
 */
import { test, expect, snap, db, loadedBookingDays } from "./fixtures";
import {
  newCustomerAccount, openAsCustomer, requestLanguageLesson, tutorAccepts, openAsLangTutor, bookingRow,
} from "./payments-helpers";
import { newInHomeCustomer } from "./inhome-helpers";

const cairoHm = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit", hourCycle: "h12" })
    .format(new Date(iso))
    .replace(/\s*(am|pm)$/i, "");

async function rescheduleOnlineLesson(
  browser: import("@playwright/test").Browser,
  customer: Awaited<ReturnType<typeof newCustomerAccount>>,
  shot: string,
) {
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  const before = await bookingRow(bookingId);

  await page.goto(`/online/lessons/${bookingId}`);
  const whenLine = page.locator("p", { has: page.locator("svg.lucide-calendar") }).first();
  await expect(whenLine).toBeVisible({ timeout: 30_000 });
  const whenBefore = await whenLine.innerText();

  await page.getByRole("button", { name: "طلب موعد آخر" }).click();
  await expect(page.getByText("اختر موعدا آخر")).toBeVisible();
  // No free-text time entry any more: only the tutor's free slots.
  await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
  await expect(page.locator('input[type="time"]')).toHaveCount(0);

  const days = page.locator("#booking-date button");
  const times = page.locator(".booking-times button:enabled");
  const noSlots = page.getByText("لا توجد مواعيد", { exact: false });
  await expect(days.first()).toBeVisible({ timeout: 30_000 });
  // PR #932 review: the strip reaches the provider's whole booking window (max_advance_days),
  // 14 days per page, not only the next 14 days.
  const { data: b } = await db.from("bookings").select("provider_id").eq("id", bookingId).single();
  const { data: pr } = await db.from("providers").select("max_advance_days").eq("id", b!.provider_id).single();
  const windowDays = Number(pr!.max_advance_days);
  if (windowDays > 14) {
    const pager = page.getByTestId("booking-date-pages");
    await expect(pager, "a window longer than 14 days has later pages").toBeVisible();
    const firstLabel = await days.first().getAttribute("aria-label");
    await pager.getByRole("button", { name: "أيام أبعد" }).click();
    await expect(days.first()).not.toHaveAttribute("aria-label", firstLabel!);
    await snap(page, `${shot}-later-days`);
    await pager.getByRole("button", { name: "أيام أقرب" }).click();
    await expect(days.first()).toHaveAttribute("aria-label", firstLabel!);
  } else {
    await expect(page.getByTestId("booking-date-pages")).toHaveCount(0);
  }
  await loadedBookingDays(page);
  let slotLabel = "";
  const dayCount = await days.count();
  for (let i = 1; i < dayCount && !slotLabel; i += 1) {
    if (await days.nth(i).isDisabled()) continue;
    await days.nth(i).click();
    await expect(times.first().or(noSlots.first())).toBeVisible({ timeout: 15_000 });
    if ((await times.count()) > 0) {
      slotLabel = (await times.first().innerText()).trim();
      await times.first().click();
    }
  }
  expect(slotLabel, "the tutor has a free slot in the days offered").not.toBe("");
  await expect(page.getByTestId("reschedule-picked")).toBeVisible();
  await snap(page, `${shot}-customer-picks-free-slot`);
  await page.getByRole("button", { name: "إرسال الطلب" }).click();
  await expect(page.getByText("بانتظار الرد…")).toBeVisible({ timeout: 30_000 });
  await snap(page, `${shot}-customer-waiting`);

  const tutor = await openAsLangTutor(browser);
  await tutor.page.goto(`/online/lessons/${bookingId}`);
  await expect(tutor.page.getByText("الموعد المقترح")).toBeVisible({ timeout: 30_000 });
  await snap(tutor.page, `${shot}-tutor-sees-request`);
  await tutor.page.getByRole("button", { name: "قبول", exact: true }).click();
  await expect.poll(async () => (await bookingRow(bookingId)).start_at, { timeout: 30_000 }).not.toBe(before.start_at);
  await tutor.context.close();

  const after = await bookingRow(bookingId);
  expect(+new Date(after.end_at) - +new Date(after.start_at), "the session length is kept")
    .toBe(+new Date(before.end_at) - +new Date(before.start_at));
  await page.reload();
  await expect(whenLine).toBeVisible({ timeout: 30_000 });
  await expect(whenLine, "the lesson page shows the new time").not.toHaveText(whenBefore);
  // The picked slot label and the lesson card both show the new start in Cairo time.
  // The card drops ":00" on the hour («8 ص»), the slot chip may keep it («8:00 ص»).
  const [h, m] = cairoHm(after.start_at).split(":");
  const startText = new RegExp(`(^|[^\\d])${h}${m === "00" ? "(:00)?" : `:${m}`}\\s*(ص|م)`);
  expect(slotLabel).toMatch(startText);
  await expect(whenLine).toContainText(startText);
  await snap(page, `${shot}-customer-sees-new-time`);
  await context.close();
}

test("n1. customer reschedules an online lesson to a free slot and the lesson page shows the new time", async ({ browser }) => {
  test.setTimeout(300_000);
  await rescheduleOnlineLesson(browser, await newCustomerAccount("n1"), "n1");
});

test("n2. a customer with a saved home address still sees the tutor's free online slots", async ({ browser }) => {
  test.setTimeout(300_000);
  // PR #932 review (P1): online slots must not be looked up as in-person for the saved address.
  await rescheduleOnlineLesson(browser, await newInHomeCustomer("n2"), "n2");
});
