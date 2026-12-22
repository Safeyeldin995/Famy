/**
 * Journey (d): a customer signs up and books the launch services, and the price
 * the customer sees on the card, before confirming and on the booking page is the
 * price the server stores (bookings.price_total).
 *
 * Launch doors (src/routes/index.tsx LANDING_ORDER, school tutoring off at launch):
 * babysitting (at home), Quran (online), elder care (at home), languages (online),
 * music (at home).
 *
 * Covered here:
 *  - d1 sign-up: a new customer signs up through the real UI (/login: phone, OTP,
 *    gender, password). The local stack's mock SMS code is replaced by a known one
 *    (setKnownOtp), the way a person types the SMS they received.
 *  - d2 babysitting at home: a provider applies (RPC fixture, the wizard itself is
 *    journey a) and the admin approves the whole application in the real admin UI
 *    (journey b's one action). The customer must then see this sitter in
 *    «جليسة أطفال» with a real price, never the 1 ج.م placeholder. An approved
 *    provider is listed only with working hours (availability_valid), so the
 *    sitter first follows her home's prompt and sets them in /pro/setup/hours.
 *  - d3 languages online: the seeded parent books an English lesson for her child
 *    through /online/tutors; card price, price before confirming, lesson page and
 *    bookings.price_total agree.
 *
 * Not covered yet (listed in the PR): Quran online, music at home and elder care at
 * home need approved providers of those services in the local seed; the d1 account
 * books nothing because a new account has no child or address yet.
 *
 * Fixture setup without a product UI: the babysitting zone link (an admin catalog
 * setting, as in journey b) and the application RPCs (submitInHomeAndTeachingApplication).
 */
import {
  test, expect, db, openAs, seed, snap, serviceBySlug, newProviderAccount,
  submitInHomeAndTeachingApplication, signUpCustomerViaPhone, openAsProvider, customerZoneNameAr,
} from "./fixtures";
import { LOCAL_CI_CHILD, LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";
import { pickFreeLessonTime } from "./payments-helpers";

/** "250 ج.م" → 250 (Latin or Arabic-Indic digits). */
function egp(text: string): number {
  const digits = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const m = digits.match(/([\d.,]+)\s*ج\.م/);
  if (!m) throw new Error(`no price in: ${text}`);
  return Number(m[1].replace(/,/g, ""));
}

test("d1. a new customer signs up through the real phone sign-up", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page, userId } = await signUpCustomerViaPhone(browser);
  await page.goto("/");
  await expect(page.getByTestId("landing-door-babysitting").or(page.getByRole("link", { name: /جليسة أطفال/ })).first()).toBeVisible({ timeout: 30_000 });
  await snap(page, "d1-customer-signed-up");
  const { data } = await db.from("providers").select("id").eq("profile_id", userId).maybeSingle();
  expect(data, "a customer sign-up never creates a provider row").toBeNull();
  await context.close();
});

test("d2. babysitting at home: the customer sees the approved sitter at Famy's price, not 1 ج.م", async ({ browser }) => {
  test.setTimeout(180_000);
  const sitting = await serviceBySlug("hourly-babysitting");
  const { data: zones } = await db.from("zones").select("id").eq("is_active", true);
  const zs = await db.from("zone_services").upsert(
    (zones ?? []).map((z) => ({ zone_id: z.id, service_id: sitting.id })),
    { onConflict: "zone_id,service_id", ignoreDuplicates: true },
  );
  expect(zs.error).toBeNull();
  const account = await newProviderAccount("d2");
  // The sitter works in the customer's area (the area she would pick in the wizard).
  const zoneNameAr = await customerZoneNameAr();
  const { data: zone } = await db.from("zones").select("id").eq("name_ar", zoneNameAr!).single();
  const app = await submitInHomeAndTeachingApplication(account, { zoneId: zone!.id });

  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${app.providerId}`);
  await expect(admin.page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  await admin.page.getByRole("button", { name: "الموافقة على الطلب بالكامل" }).first().click();
  await admin.page.getByRole("dialog").getByRole("button", { name: "الموافقة على الطلب بالكامل" }).click();
  await expect(admin.page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد")).toBeVisible({ timeout: 30_000 });
  await admin.context.close();

  // An approved sitter is listed only once she has working hours (marketplace eligibility:
  // availability_valid). Hours are set after approval, so her home tells her to set them;
  // she does it through the real setup screen.
  const pro = await openAsProvider(browser, account);
  await pro.page.goto("/pro");
  await expect(pro.page.getByText("حدد مواعيد عملك لتظهر للعملاء")).toBeVisible({ timeout: 30_000 });
  await snap(pro.page, "d2-sitter-home-hours-prompt");
  await pro.page.getByRole("link", { name: "حدد مواعيد العمل" }).or(pro.page.getByRole("button", { name: "حدد مواعيد العمل" })).first().click();
  for (const day of ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"]) {
    await pro.page.getByRole("button", { name: day, exact: true }).click();
  }
  await pro.page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(pro.page).not.toHaveURL(/\/pro\/setup\/hours/, { timeout: 30_000 });
  await pro.page.goto("/pro");
  await expect(pro.page.getByText("حدد مواعيد عملك لتظهر للعملاء")).toHaveCount(0, { timeout: 30_000 });
  await snap(pro.page, "d2-sitter-home-after-hours");
  await pro.context.close();

  const { page, context } = await openAs(browser, "customer");
  await page.goto("/category/babysitting");
  await expect(page.getByRole("heading", { name: "جليسة أطفال", level: 1 })).toBeVisible({ timeout: 30_000 });
  const card = page.getByRole("link").filter({ hasText: account.fullName }).first();
  await snap(page, "d2-babysitting-category");
  // What the customer sees: the newly approved sitter is listed with a real price.
  await expect(card, "approved sitter is listed in «جليسة أطفال»").toBeVisible({ timeout: 15_000 });
  const shown = egp(await card.innerText());
  expect(shown, "card price is Famy's babysitting price, not the 1 ج.م placeholder").toBeGreaterThan(1);
  await card.click();
  await expect(page.getByText("مقدم الخدمة غير موجود")).toHaveCount(0);
  await expect(page.getByText(`${shown} ج.م`).first()).toBeVisible();
  await snap(page, "d2-babysitting-provider-page");
  await context.close();
});

test("d3. languages online: card price, price before confirming, lesson page and server total agree", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await openAs(browser, "customer");
  await page.goto("/online/tutors");
  await page.getByRole("group", { name: "نوع الحصة" }).getByRole("button", { name: "تعلم لغات", exact: true }).click();
  const learners = page.getByRole("group", { name: "لمن الحجز؟" });
  await learners.getByRole("button", { name: LOCAL_CI_CHILD.firstName }).click();
  await page.getByRole("group", { name: "اللغة" }).getByRole("button", { name: "إنجليزي" }).click();
  await page.getByRole("group", { name: "المستوى" }).getByRole("button", { name: "مبتدئ" }).click();
  const card = page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.langTutor.fullName) }).first();
  await expect(card).toBeVisible();
  const cardPrice = egp(await card.innerText());
  await snap(page, "d3-languages-tutors");
  await card.click();
  await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}\/request/);

  const forWhom = page.getByRole("group", { name: "لمن الحجز؟" });
  await forWhom.getByRole("button", { name: LOCAL_CI_CHILD.firstName }).click();
  await page.getByRole("button", { name: /60 دقيقة/ }).click();
  await pickFreeLessonTime(page);
  // Before confirming, the customer sees the lesson price from the card.
  await expect(page.getByText(new RegExp(`${cardPrice}\\s*ج\\.م`)).first()).toBeVisible();
  await snap(page, "d3-languages-review");
  const reviewText = await page.locator("body").innerText();
  await page.getByRole("button", { name: "اطلب حصة" }).click();
  await expect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/);
  const bookingId = page.url().match(/lessons\/([0-9a-f-]{36})/)![1];

  const { data: booking, error } = await db
    .from("bookings")
    .select("status, service_mode, price_subtotal, price_total, provider_id")
    .eq("id", bookingId)
    .single();
  expect(error).toBeNull();
  expect(booking).toMatchObject({ status: "pending", service_mode: "online", provider_id: seed.langProviderId });
  expect(Number(booking!.price_subtotal), "server lesson price equals the card price").toBe(cardPrice);
  // The amount the customer is charged was on screen before they confirmed.
  expect(reviewText, "the total charged was shown before confirming").toMatch(
    new RegExp(`${Number(booking!.price_total)}\\s*ج\\.م`),
  );
  // The lesson page shows the same total.
  await expect(page.getByText(new RegExp(`${Number(booking!.price_total)}\\s*ج\\.م`)).first()).toBeVisible({ timeout: 30_000 });
  await snap(page, "d3-languages-lesson-page");
  // D2: an online lesson is paid only after the teacher accepts. While it is pending the
  // customer sees no pay action, here or through the old booking link.
  await expect(page.getByRole("heading", { name: "ادفع ثمن الحصة" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^ادفع/ })).toHaveCount(0);
  await page.goto(`/booking/${bookingId}`);
  await expect(page).toHaveURL(new RegExp(`/online/lessons/${bookingId}`), { timeout: 30_000 });
  await expect(
    page.getByText(new RegExp(`${Number(booking!.price_total)}\\s*ج\\.م`)).first(),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "ادفع ثمن الحصة" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^ادفع/ })).toHaveCount(0);
  await snap(page, "d3-languages-pending-no-pay");
  await context.close();
});
