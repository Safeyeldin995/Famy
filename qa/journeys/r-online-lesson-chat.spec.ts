/**
 * Journey (r): the chat of an online lesson on the website, for the customer and the tutor.
 *
 *  r1 both write from the lesson page (/online/lessons/<id>) and each sees the other's
 *     message; the tutor sees the customer's name; the system message is in Arabic, also on
 *     /messages/<id>; a tutor opening the message notification, or signing in from the email
 *     link, lands on the chat. On a phone the time and the join button stay above the chat,
 *     and a chat link keeps the join button in view.
 *  r2 before the tutor accepts there is no chat; after a cancellation both can read the chat
 *     but not write, and the server refuses a message too.
 *
 * Setup without a product UI: fresh customer + child, wallet credit (admin RPC) and time
 * passing (shiftLessonStart), as in payments-helpers.ts. Email delivery is external: r1 opens
 * the notification's own deep link, which is what the email button carries.
 */
import type { Browser, Page } from "@playwright/test";
import { LOCAL_CI_PASSWORD, LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";
import { stubExternalNetwork } from "../local-ci/stub-network";
import { test, expect, snap, db, waitForHydration } from "./fixtures";
import {
  newCustomerAccount, openAsCustomer, creditWallet, requestLanguageLesson, tutorAccepts,
  openAsLangTutor, bookingRow, shiftLessonStart, langTutorAccount,
} from "./payments-helpers";

const chat = (page: Page) => page.locator("#chat");
const composer = (page: Page) => chat(page).getByPlaceholder("اكتب رسالة…");
const joinButton = (page: Page) => page.getByRole("button", { name: "ادخل إلى الحصة" });

async function write(page: Page, text: string) {
  await composer(page).fill(text);
  await chat(page).getByRole("button", { name: "إرسال" }).click();
  await expect(chat(page).getByText(text)).toBeVisible({ timeout: 15_000 });
  await expect(composer(page), "the message was accepted").toHaveValue("");
}

async function conversationId(bookingId: string) {
  const { data, error } = await db.from("conversations").select("id").eq("booking_id", bookingId).single();
  if (error) throw error;
  return data.id as string;
}

async function expectNoSidewaysScroll(page: Page) {
  const [content, viewport] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(content, "no sideways scroll").toBeLessThanOrEqual(viewport);
}

/** The person taps «تأكيد» in the wallet payment panel of the lesson page. */
async function payFromWallet(page: Page, bookingId: string) {
  await page.goto(`/online/lessons/${bookingId}`);
  const pay = page.getByRole("heading", { name: "ادفع ثمن الحصة" });
  await expect(pay).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await pay.locator("xpath=..").getByRole("button", { name: "تأكيد", exact: true }).click();
  await expect(pay).toHaveCount(0, { timeout: 30_000 });
}

async function openLessonChat(page: Page, bookingId: string) {
  // Same URL with only a hash change does not reload booking times after shiftLessonStart.
  await page.goto(`/online/lessons/${bookingId}`);
  await page.goto(`/online/lessons/${bookingId}#chat`);
  await expect(chat(page)).toBeVisible({ timeout: 30_000 });
}

async function openSignedOut(browser: Browser) {
  const context = await browser.newContext();
  await stubExternalNetwork(context);
  return { context, page: await context.newPage() };
}

test("r1. customer and tutor talk on the lesson page; notifications and email links open the chat", async ({ browser }) => {
  test.setTimeout(300_000);
  const customer = await newCustomerAccount("r1");
  await creditWallet(customer.userId, 2000);
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await tutorAccepts(browser, bookingId);
  await payFromWallet(page, bookingId);
  await openLessonChat(page, bookingId);

  await expect(chat(page).getByText("تم تأكيد الحجز"), "the system message is in Arabic").toBeVisible({ timeout: 30_000 });
  const fromCustomer = `مرحبا، هل نبدأ بالمحادثة ${bookingId.slice(0, 6)}`;
  await write(page, fromCustomer);

  // Abusive words: the page answers before sending, and the server refuses them from any client.
  await composer(page).fill("يا كلب");
  await chat(page).getByRole("button", { name: "إرسال" }).click();
  await expect(chat(page).getByText("في النص كلمات غير لائقة، عدله ثم أرسله")).toBeVisible();
  const refused = await db.from("messages").insert({ conversation_id: await conversationId(bookingId), body: "يا كلب" });
  expect(refused.error?.message).toContain("abusive_language");
  await composer(page).fill("");

  // The tutor opens the newest message notification and lands on the chat of this lesson.
  const tutor = await openAsLangTutor(browser);
  await tutor.page.goto("/pro/notifications");
  await tutor.page.getByRole("button", { name: /لديك رسالة جديدة من العميل/ }).first().click();
  await expect(tutor.page, "the notification opens the lesson's chat").toHaveURL(
    new RegExp(`/online/lessons/${bookingId}[^#]*#chat$`),
    { timeout: 30_000 },
  );
  await expect(chat(tutor.page).getByText(fromCustomer)).toBeVisible({ timeout: 30_000 });
  await expect(composer(tutor.page)).toBeInViewport();
  await expect(tutor.page.getByText(customer.fullName), "the tutor sees the customer's name").toBeVisible();
  await expect(chat(tutor.page).getByText("تم تأكيد الحجز")).toBeVisible();
  const fromTutor = `أهلا، نعم نبدأ بها ${bookingId.slice(0, 6)}`;
  await write(tutor.page, fromTutor);
  await snap(tutor.page, "r1-tutor-chat");

  await expect(chat(page).getByText(fromTutor), "the customer sees the reply without a reload").toBeVisible({ timeout: 20_000 });
  await snap(page, "r1-customer-chat");

  // Both sides have read the chat, as in the app (booking_message_reads).
  const { data: reads } = await db.from("booking_message_reads").select("user_id").eq("booking_id", bookingId);
  const tutorId = (await langTutorAccount()).userId;
  expect((reads ?? []).map((r) => r.user_id).sort()).toEqual([customer.userId, tutorId].sort());

  // The customer on a phone: whole step labels, no sideways scroll, readable time on own messages.
  const desktop = page.viewportSize()!;
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    const steps = page.getByRole("list", { name: "خطوات الحصة" });
    for (const label of ["تم الطلب", "موافقة المدرس", "الدفع", "الحصة"]) {
      await expect(steps.getByText(label, { exact: true })).toBeVisible();
    }
    const labels = steps.locator("li[data-testid^='online-lesson-progress-'] > span:last-child");
    await expect(labels).toHaveCount(4);
    const clipped = await labels.evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
    );
    expect(clipped, "no step label is cut").toEqual([]);
    await expectNoSidewaysScroll(page);
    await snap(page, `r1-customer-lesson-${width}`);
  }
  await page.setViewportSize(desktop);
  await expect(chat(page).getByText(fromCustomer).locator("xpath=following-sibling::div")).toHaveCSS("color", "rgb(255, 255, 255)");

  // The customer's own chat page shows the system message in Arabic too.
  const thread = `/messages/${await conversationId(bookingId)}`;
  await page.goto(thread);
  await expect(page.getByText(fromTutor)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("تم تأكيد الحجز")).toBeVisible();
  await expect(page.getByText("Booking confirmed.")).toHaveCount(0);
  await snap(page, "r1-customer-messages-page");
  await context.close();

  // A tutor on a phone, minutes before the lesson.
  await shiftLessonStart(bookingId, 5);
  for (const width of [360, 390]) {
    await tutor.page.setViewportSize({ width, height: 740 });
    await tutor.page.goto(`/online/lessons/${bookingId}`);
    await expect(joinButton(tutor.page), "time and join come first").toBeInViewport();
    await expect(tutor.page.getByText(customer.fullName)).toBeInViewport();
    await tutor.page.getByRole("button", { name: "المحادثة" }).click();
    await expect(composer(tutor.page)).toBeVisible({ timeout: 30_000 });
    await expect(joinButton(tutor.page), "join stays in view with the chat open").toBeInViewport();
    const join = (await joinButton(tutor.page).boundingBox())!;
    const panel = (await chat(tutor.page).boundingBox())!;
    expect(Math.round(join.width), "the join button fills the column").toBe(Math.round(panel.width));
    expect(panel.y, "the chat is below the join button").toBeGreaterThan(join.y + join.height);
    await expectNoSidewaysScroll(tutor.page);
    await snap(tutor.page, `r1-tutor-lesson-${width}`);

    await tutor.page.goto("about:blank");
    await tutor.page.goto(thread);
    await expect(tutor.page).toHaveURL(/#chat$/, { timeout: 30_000 });
    await expect(composer(tutor.page), "a chat link opens at the composer").toBeInViewport({ timeout: 15_000 });
    await expect(joinButton(tutor.page), "with the join button still in view").toBeInViewport();
  }
  await tutor.context.close();

  // The email button, signed out: after signing in the tutor lands on the chat.
  const fresh = await openSignedOut(browser);
  await fresh.page.goto(thread);
  await expect(fresh.page).toHaveURL(/\/login/, { timeout: 30_000 });
  await fresh.page.goto("/auth/email-login");
  await waitForHydration(fresh.page);
  await fresh.page.getByLabel("البريد الإلكتروني").fill(LOCAL_CI_USERS.langTutor.email);
  await fresh.page.getByRole("textbox", { name: "كلمة المرور", exact: true }).fill(LOCAL_CI_PASSWORD);
  await fresh.page.getByRole("button", { name: "تسجيل الدخول" }).click();
  await expect(fresh.page).toHaveURL(new RegExp(`/online/lessons/${bookingId}[^#]*#chat$`), { timeout: 30_000 });
  await expect(chat(fresh.page).getByText(fromCustomer)).toBeVisible({ timeout: 30_000 });
  await fresh.context.close();
});

test("r2. no chat before the tutor accepts; read-only for both after a cancellation", async ({ browser }) => {
  test.setTimeout(300_000);
  const customer = await newCustomerAccount("r2");
  const { page, context } = await openAsCustomer(browser, customer);
  const bookingId = await requestLanguageLesson(page, customer.childName);
  await expect(page.getByRole("button", { name: "المحادثة" })).toHaveCount(0);
  await expect(composer(page)).toHaveCount(0);

  await tutorAccepts(browser, bookingId);
  await openLessonChat(page, bookingId);
  const text = `رسالة قبل الإلغاء ${bookingId.slice(0, 6)}`;
  await expect(composer(page)).toBeVisible({ timeout: 30_000 });
  await write(page, text);

  await page.getByRole("button", { name: "إلغاء الحصة" }).click();
  const dialog = page.locator("div.fixed.inset-0").filter({ has: page.getByRole("combobox") });
  const reason = dialog.getByRole("combobox").locator("option:not([disabled])").first();
  await expect(reason).toBeAttached({ timeout: 15_000 });
  await dialog.getByRole("combobox").selectOption((await reason.getAttribute("value"))!);
  await dialog.getByRole("button", { name: "تأكيد" }).click();
  await expect.poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 }).toBe("cancelled");

  const tutor = await openAsLangTutor(browser);
  await openLessonChat(page, bookingId);
  await openLessonChat(tutor.page, bookingId);
  for (const p of [page, tutor.page]) {
    await expect(chat(p).getByText("أغلقت هذه المحادثة", { exact: false }), "read-only note").toBeVisible({ timeout: 30_000 });
    await expect(chat(p).getByText(text), "the history stays").toBeVisible();
    await expect(chat(p).getByText("تم إلغاء الحجز")).toBeVisible({ timeout: 15_000 });
    await expect(composer(p)).toHaveCount(0);
  }
  await snap(tutor.page, "r2-tutor-read-only");

  const refused = await customer.client.from("messages").insert({
    conversation_id: await conversationId(bookingId),
    sender_id: customer.userId,
    sender_role: "customer",
    body: "رسالة بعد الإلغاء",
  });
  expect(refused.error?.message, "the server closes the chat too").toContain("chat_closed");
  await tutor.context.close();
  await context.close();
});
