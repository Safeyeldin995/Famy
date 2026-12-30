/**
 * UI-only steps for whole journeys (#1075). Allowed simulations: OTP (setKnownOtp), Paymob
 * webhook RPCs, lesson/visit clock shifts, LiveKit attendance RPCs for online completion.
 */
import type { Browser, Page } from "@playwright/test";
import { expect as pwExpect } from "@playwright/test";
import {
  signUpProviderViaPhone,
  signUpCustomerViaPhone,
  openAsProvider,
  serviceBySlug,
  providerIdFor,
  customerZoneNameAr,
  acceptAndApprove,
  jpegFile,
  JPEG,
  loadedBookingDays,
  openAs,
  type ProviderAccount,
} from "../journeys/fixtures";
import {
  egp,
  money,
  bookingRow,
  latestPayment,
  simulatePaymobCardCapture,
  pickFreeLessonTime,
  shiftLessonStart,
  walletAvailable,
} from "../journeys/payments-helpers";
import { shiftVisit } from "../journeys/inhome-helpers";
import { db } from "../journeys/fixtures";
import type { JourneySteps } from "./wj-fixtures";
import { productFault } from "./wj-fixtures";

export type LiveProvider = {
  account: ProviderAccount;
  providerId: string;
  fullName: string;
};

export type LiveCustomer = {
  userId: string;
  fullName: string;
  childName: string;
  elderName?: string;
  context: Awaited<ReturnType<typeof signUpCustomerViaPhone>>["context"];
  page: Page;
};

const DAYS = ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"];

const VISIBLE_HOME = /ملفك ظاهر للعملاء/;
const HIDDEN_HOME = /ملفك لم يظهر للعملاء بعد/;
const AWAITING_PAYMENT_HOME = /(?:في انتظار الدفع|بانتظار الدفع)/;

async function marketplaceEligibleCount(providerId: string) {
  const { data, error } = await db.rpc("provider_marketplace_eligibility", {
    p_provider_id: providerId,
  });
  if (error) throw error;
  return (data ?? []).filter((row: { is_eligible?: boolean }) => row.is_eligible).length;
}

/** After admin approval: provider /pro visibility must match marketplace eligibility (#1081). */
export async function assertProviderHomeMarketplaceVisibility(
  browser: Browser,
  account: ProviderAccount,
  providerId: string,
  steps: JourneySteps,
  snapLabel: string,
) {
  const eligible = (await marketplaceEligibleCount(providerId)) > 0;
  const pro = await openAsProvider(browser, account);
  await pro.page.goto("/pro");
  await pwExpect(pro.page.locator("[data-pro-home]")).toBeVisible({ timeout: 30_000 });
  const main = await pro.page.locator("[data-pro-home]").innerText();
  const saysVisible = VISIBLE_HOME.test(main);
  const saysHidden = HIDDEN_HOME.test(main);
  if (eligible && !saysVisible) {
    productFault(1081, "provider home hides a provider who is marketplace-eligible");
  }
  if (!eligible && !saysHidden) {
    productFault(1081, "provider home says visible but no marketplace-eligible services");
  }
  await steps.snap(pro.page, snapLabel);
  await pro.context.close();
}

export type ProviderHomeBookingPhase = "pending_request" | "awaiting_payment" | "paid";

async function bookingPhase(bookingId: string): Promise<ProviderHomeBookingPhase> {
  const b = await bookingRow(bookingId);
  if (b.status === "pending") return "pending_request";
  const pay = await latestPayment(bookingId);
  if (pay?.status === "captured") return "paid";
  if (b.status === "confirmed" && pay && pay.status !== "captured") return "awaiting_payment";
  if (b.status === "confirmed" && !pay) return "awaiting_payment";
  return "pending_request";
}

/** After the first booking: request card / upcoming must match payment truth (#1081). */
export async function assertProviderHomeBookingTruth(
  browser: Browser,
  account: ProviderAccount,
  bookingId: string,
  customerName: string,
  steps: JourneySteps,
  snapLabel: string,
  expected: ProviderHomeBookingPhase,
) {
  const actual = await bookingPhase(bookingId);
  if (actual !== expected) {
    throw new Error(
      `booking ${bookingId}: expected home phase ${expected}, database has ${actual}`,
    );
  }
  const pro = await openAsProvider(browser, account);
  await pro.page.goto("/pro");
  await pwExpect(pro.page.locator("[data-pro-home]")).toBeVisible({ timeout: 30_000 });
  const home = pro.page.locator("[data-pro-home]");
  if (expected === "pending_request") {
    await pwExpect(home.getByRole("article").filter({ hasText: customerName })).toBeVisible({
      timeout: 30_000,
    });
  } else {
    const upcoming = home.getByText("مواعيدك القادمة").locator("xpath=..");
    await pwExpect(upcoming.getByText(customerName)).toBeVisible({ timeout: 30_000 });
    const upcomingText = await upcoming.innerText();
    if (expected === "awaiting_payment") {
      if (!AWAITING_PAYMENT_HOME.test(upcomingText)) {
        productFault(
          1081,
          "provider home upcoming booking missing «في انتظار الدفع» while payment is not captured",
        );
      }
    } else if (AWAITING_PAYMENT_HOME.test(upcomingText)) {
      productFault(1081, "provider home still shows awaiting payment after capture");
    }
  }
  await steps.snap(pro.page, snapLabel);
  await pro.context.close();
}

export async function adminApprove(
  browser: Browser,
  account: ProviderAccount,
  providerId: string,
  steps: JourneySteps,
) {
  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${providerId}`);
  await pwExpect(admin.page.getByRole("heading", { name: account.fullName })).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(admin.page, "admin-review");
  await acceptAndApprove(admin.page);
  await pwExpect(
    admin.page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد"),
  ).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(admin.page, "admin-approved");
  await admin.context.close();
  await assertProviderHomeMarketplaceVisibility(
    browser,
    account,
    providerId,
    steps,
    "provider-home-after-approval",
  );
}

export async function providerSetAllWorkingHours(
  browser: Browser,
  account: ProviderAccount,
  steps: JourneySteps,
) {
  const pro = await openAsProvider(browser, account);
  await pro.page.goto("/pro");
  const link = pro.page
    .getByRole("link", { name: "حدد مواعيد العمل" })
    .or(pro.page.getByRole("button", { name: "حدد مواعيد العمل" }))
    .first();
  if (await link.isVisible().catch(() => false)) {
    await link.click();
    for (const day of DAYS) await pro.page.getByRole("button", { name: day, exact: true }).click();
    await pro.page.getByRole("button", { name: "حفظ", exact: true }).click();
    await pwExpect(pro.page).not.toHaveURL(/\/pro\/setup\/hours/, { timeout: 30_000 });
    await steps.snap(pro.page, "provider-hours-saved");
  }
  await pro.context.close();
}

async function applyCommonPersonal(page: Page, fullName: string) {
  await page.goto("/pro/apply");
  await pwExpect(page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("الاسم كما في البطاقة").fill(fullName);
  await page.locator("#apply-birth-date").fill("1990-05-01");
  await page.getByRole("button", { name: "المحافظة" }).click();
  await page
    .getByRole("option", { name: "القاهرة" })
    .or(page.getByRole("button", { name: "القاهرة" }))
    .first()
    .click();
  await page.locator("#apply-photo input[type=file]").setInputFiles(jpegFile("photo.jpg"));
  await page.getByRole("button", { name: "التالي" }).click();
}

async function pickZone(page: Page) {
  const zoneNameAr = await customerZoneNameAr();
  await page
    .locator("#apply-zones")
    .getByRole("button")
    .filter({ hasText: zoneNameAr! })
    .first()
    .click();
}

async function applyFinishSubmit(page: Page, steps: JourneySteps, shot: string) {
  await pwExpect(page.getByText("الخطوة 3 من 3")).toBeVisible({ timeout: 30_000 });
  await page.locator("#apply-id-front input[type=file]").setInputFiles(jpegFile("front.jpg"));
  await page.locator("#apply-id-back input[type=file]").setInputFiles(jpegFile("back.jpg"));
  await page
    .getByText("تأكيد صحة البيانات")
    .or(page.locator("label:has(input[type=checkbox])").last())
    .first()
    .click();
  await steps.snap(page, `${shot}-step3`);
  await page.getByRole("button", { name: "أرسل الطلب" }).click();
  await pwExpect(page.getByText(/نراجع طلبك|قيد المراجعة/).first()).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(page, `${shot}-submitted`);
}

/** Hourly babysitting provider: real phone sign-up + apply wizard. */
export async function providerSignUpApplyBabysitting(
  browser: Browser,
  label: string,
  steps: JourneySteps,
): Promise<LiveProvider> {
  const { context, page, userId } = await signUpProviderViaPhone(browser);
  const fullName = `مقدمة ${label} تجربة`;
  await steps.snap(page, "provider-signed-up");
  await applyCommonPersonal(page, fullName);
  await steps.snap(page, "apply-step1");
  await pwExpect(page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("radio", { name: /جليسة أطفال/ })
    .first()
    .click();
  await pickZone(page);
  const services = page.locator("#apply-services");
  const hourly = services.getByRole("checkbox", { name: /جليسة أطفال بالساعة/ });
  if ((await hourly.getAttribute("aria-checked")) !== "true") await hourly.click();
  const babysitting = page.locator("#apply-babysitting");
  await babysitting.getByRole("group").getByRole("button").first().click();
  const unitText = await page.locator("#apply-services").innerText();
  if (/الحصة/.test(unitText) && !/ساعة/.test(unitText)) {
    productFault(1067, "babysitting apply shows ج.م / الحصة instead of ج.م / ساعة");
  }
  await steps.snap(page, "apply-step2-babysitting");
  await page.getByRole("button", { name: "التالي" }).click();
  await applyFinishSubmit(page, steps, "babysit");
  await context.close();
  const account = await freshProviderSession(browser, userId, fullName);
  return { account, providerId: await providerIdFor(userId), fullName };
}

async function freshProviderSession(
  _browser: Browser,
  userId: string,
  fullName: string,
): Promise<ProviderAccount> {
  const { createClient } = await import("@supabase/supabase-js");
  const { LOCAL_CI_PASSWORD } = await import("../local-ci/fixtures.mjs");
  const { data: users } = await db.auth.admin.listUsers({ perPage: 200 });
  const email =
    users.users.find((u) => u.id === userId)?.email ?? `journey-${userId}@famy-local-ci.test`;
  const client = createClient(
    process.env.LOCAL_SUPABASE_URL!,
    process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { autoRefreshToken: false, persistSession: false },
    },
  );
  const signIn = await client.auth.signInWithPassword({ email, password: LOCAL_CI_PASSWORD });
  if (signIn.error || !signIn.data.session) throw signIn.error ?? new Error("provider session");
  return { email, userId, fullName, client, session: signIn.data.session };
}

export async function customerSignUpWithProfile(
  browser: Browser,
  label: string,
  steps: JourneySteps,
  opts: { child?: boolean; elder?: boolean } = { child: true },
): Promise<LiveCustomer> {
  const { context, page, userId } = await signUpCustomerViaPhone(browser);
  const fullName = `عميلة ${label} تجربة`;
  await steps.snap(page, "customer-signed-up");
  await completeSetupAddressIfNeeded(page, steps);
  const childName = opts.child !== false ? await addChildViaUi(page, steps, "ليلى") : "سليم";
  let elderName: string | undefined;
  if (opts.elder) elderName = await addAdultFamilyMember(page, steps, "نادية التجربة");
  await page.goto("/home");
  await steps.snap(page, "customer-home");
  return { userId, fullName, childName, elderName, context, page };
}

async function completeSetupAddressIfNeeded(page: Page, steps: JourneySteps) {
  await page.goto("/setup");
  const title = page.getByRole("heading", { name: "أكمل بياناتك" });
  if (!(await title.isVisible().catch(() => false))) return;
  const areaBtn = page.getByRole("button", { name: /منطقة|Sheikh|التجربة/ }).first();
  if (await areaBtn.isVisible().catch(() => false)) await areaBtn.click();
  await page.getByPlaceholder("اسم الشارع وأقرب علامة مميزة").fill("منزل التجربة 12");
  await page.getByPlaceholder("رقم الفيلا أو العمارة").fill("3");
  const mapBtn = page.getByRole("button", { name: /موقعي الحالي|تحديد/ }).first();
  if (await mapBtn.isVisible().catch(() => false)) await mapBtn.click();
  await steps.snap(page, "customer-setup");
  const cont = page.getByRole("button", { name: "متابعة" });
  if (await cont.isEnabled().catch(() => false)) {
    await cont.click();
    await pwExpect(page).toHaveURL(/\/home/, { timeout: 30_000 });
  }
}

async function addChildViaUi(page: Page, steps: JourneySteps, firstName: string) {
  await page.goto("/online/students");
  await page
    .getByRole("button", { name: /أضف طفلا/ })
    .first()
    .click();
  const body = page.getByTestId("add-child-sheet-body");
  await pwExpect(body).toBeVisible();
  await body.getByPlaceholder("اكتب الاسم بالكامل").fill(`${firstName} التجربة`);
  await body.getByRole("button", { name: "الابنة" }).click();
  const age = body.getByTestId("member-age-0").or(body.getByTestId("member-age-1")).first();
  await age.scrollIntoViewIfNeeded();
  await age.click();
  await body.getByTestId("family-member-save").click();
  await pwExpect(body).toBeHidden({ timeout: 30_000 });
  await steps.snap(page, "customer-child-added");
  return firstName;
}

async function addAdultFamilyMember(page: Page, steps: JourneySteps, name: string) {
  await page.goto("/family-members/new");
  await page.getByPlaceholder(/الاسم|اكتب الاسم/).fill(name);
  await page
    .getByRole("button", { name: /الأم|أم/ })
    .first()
    .click();
  await page.locator('input[type="date"]').first().fill("1950-01-01");
  await page.getByRole("button", { name: "حفظ" }).click();
  await pwExpect(page).toHaveURL(/\/family-members/, { timeout: 30_000 });
  await steps.snap(page, "customer-elder-added");
  return name;
}

export async function findProviderOnHome(
  page: Page,
  door: "babysitting" | "elderly-care" | "quran" | "languages" | "music",
  providerName: string,
  steps: JourneySteps,
) {
  await page.goto("/home");
  const doorEl = page.getByTestId(`home-door-${door}`);
  await pwExpect(doorEl, `signed-in home shows ${door}`).toBeVisible({ timeout: 30_000 });
  await steps.snap(page, `home-before-${door}`);
  await doorEl.click();
  const card = page
    .getByRole("link")
    .filter({ hasText: providerName })
    .or(page.getByText(providerName))
    .first();
  try {
    await pwExpect(card, "customer finds the new provider from home").toBeVisible({
      timeout: 30_000,
    });
  } catch (e) {
    if (door === "quran" || door === "languages") {
      productFault(1074, "signed-in customer cannot reach online tutors from home/category");
    }
    if (door === "quran")
      productFault(1073, "approved tutor has no teaching row so search is empty");
    throw e;
  }
  await steps.snap(page, `listed-${door}`);
  return card;
}

export async function bookInHomeCard(
  page: Page,
  providerId: string,
  recipientPattern: RegExp,
  steps: JourneySteps,
  beforeReview?: (page: Page) => Promise<void>,
) {
  await page.goto(`/book/${providerId}`);
  await pwExpect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  const days = await loadedBookingDays(page);
  let open = 3;
  while (open < 12 && (await days.nth(open).isDisabled())) open += 1;
  await days.nth(open).click();
  await page.locator(".booking-times button:enabled").first().click();
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
  await pwExpect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
  if (
    await page
      .getByText("جنس مقدم الرعاية")
      .isVisible()
      .catch(() => false)
  ) {
    productFault(1071, "elder care asks caregiver gender on booking step instead of search");
  }
  if (beforeReview) await beforeReview(page);
  else await page.getByRole("button", { name: recipientPattern }).click();
  await page.getByRole("button", { name: "راجع وأكد" }).click();
  await pwExpect(page.getByRole("heading", { name: "راجع وأكد", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "الدفع بالبطاقة" }).click();
  const main = page.getByRole("main");
  const reviewText = await main.innerText();
  const totalMatch = reviewText.match(/الإجمالي\s*([\d,.]+\s*ج\.م)/);
  if (!totalMatch) throw new Error(`no total on review: ${reviewText}`);
  const shownTotal = egp(totalMatch[1]);
  await steps.snap(page, "review-card-pay");
  await page.getByRole("button", { name: /^(تأكيد الحجز|ادفع)/ }).click();
  await pwExpect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 60_000 });
  const bookingId = page.url().match(/booking\/([0-9a-f-]{36})/)![1];
  return { bookingId, shownTotal };
}

export async function payBookingCardIfNeeded(bookingId: string, shownTotal: number) {
  await pwExpect
    .poll(async () => (await latestPayment(bookingId))?.payment_method_type, { timeout: 45_000 })
    .toBe("online");
  const payment = (await latestPayment(bookingId))!;
  await simulatePaymobCardCapture(payment.id, shownTotal);
}

export async function completeInHomeVisitCardJourney(
  browser: Browser,
  pro: LiveProvider,
  customer: LiveCustomer,
  bookingId: string,
  shownTotal: number,
  steps: JourneySteps,
) {
  await assertProviderHomeBookingTruth(
    browser,
    pro.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  const proCtx = await openAsProvider(browser, pro.account);
  await proCtx.page.goto(`/pro/booking/${bookingId}`);
  await proCtx.page.getByRole("button", { name: "اقبل الطلب", exact: true }).click();
  await pwExpect
    .poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 })
    .toBe("confirmed");
  await steps.snap(proCtx.page, "provider-accepted");
  await proCtx.context.close();
  await assertProviderHomeBookingTruth(
    browser,
    pro.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  const proCtx2 = await openAsProvider(browser, pro.account);
  await customer.page.goto(`/booking/${bookingId}`);
  await payBookingCardIfNeeded(bookingId, shownTotal);
  await steps.snap(customer.page, "customer-paid");
  await assertProviderHomeBookingTruth(
    browser,
    pro.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-paid",
    "paid",
  );
  await shiftVisit(bookingId, 10);
  await completeInHomeLifecycle(proCtx2.page, customer.page, bookingId, steps);
  await rateAndAssertEarnings(
    proCtx2.page,
    customer.page,
    bookingId,
    customer.fullName,
    shownTotal,
    steps,
  );
  await proCtx2.context.close();
}

async function confirmDialog(page: Page) {
  const dialog = page.getByRole("dialog");
  if (await dialog.isVisible().catch(() => false)) {
    await dialog
      .getByRole("button", { name: /^(تأكيد|نعم.*|إنهاء)$/ })
      .last()
      .click();
  }
}

async function completeInHomeLifecycle(
  proPage: Page,
  custPage: Page,
  bookingId: string,
  steps: JourneySteps,
) {
  const status = async () => (await bookingRow(bookingId)).status;
  await proPage.goto(`/pro/booking/${bookingId}`);
  await proPage.getByRole("button", { name: "في الطريق", exact: true }).click();
  await confirmDialog(proPage);
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("on_the_way");
  await proPage.getByRole("button", { name: "وصلت", exact: true }).click();
  await confirmDialog(proPage);
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("arrived");
  await custPage.goto(`/booking/${bookingId}`);
  await custPage.getByRole("button", { name: "تأكيد الوصول" }).click();
  const dlg = custPage.getByRole("dialog", { name: "هل وصل مقدم الخدمة؟" });
  if (await dlg.isVisible().catch(() => false))
    await dlg.getByRole("button", { name: "تأكيد", exact: true }).click();
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("in_progress");
  const past = new Date(Date.now() - (4 * 60 + 1) * 60_000).toISOString();
  await shiftVisit(bookingId, -(4 * 60 + 1), {
    session_started_at: past,
    arrival_confirmed_at: past,
  });
  await proPage.goto(`/pro/booking/${bookingId}`);
  await proPage.getByRole("button", { name: "إنهاء", exact: true }).click();
  await confirmDialog(proPage);
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("completion_requested");
  await custPage.goto(`/booking/${bookingId}`);
  await custPage.getByRole("button", { name: "نعم، انتهت" }).click();
  await confirmDialog(custPage);
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("completed");
  await steps.snap(custPage, "visit-completed");
}

async function rateAndAssertEarnings(
  proPage: Page,
  custPage: Page,
  bookingId: string,
  customerName: string,
  customerTotal: number,
  steps: JourneySteps,
) {
  await custPage.goto(`/booking/${bookingId}`);
  await custPage.getByRole("button", { name: "5 من 5 نجوم" }).click();
  await custPage.getByPlaceholder(/أخبرنا|رأيك/).fill("تجربة رحلة كاملة");
  await custPage.getByRole("button", { name: "إرسال التقييم" }).click();
  await pwExpect(custPage.getByText("شكرا لتقييمك")).toBeVisible({ timeout: 30_000 });
  await steps.snap(custPage, "rated");
  const { data: b } = await db
    .from("bookings")
    .select("price_total, price_provider_net, price_commission_amount")
    .eq("id", bookingId)
    .single();
  pwExpect(Number(b!.price_total)).toBe(customerTotal);
  pwExpect(Number(b!.price_provider_net)).toBeGreaterThan(0);
  await proPage.goto("/pro/earnings");
  await pwExpect(proPage.getByText(customerName).first()).toBeVisible({ timeout: 30_000 });
  await pwExpect(proPage.getByText(money(Number(b!.price_provider_net))).first()).toBeVisible();
  await steps.snap(proPage, "provider-earnings");
}

export async function providerSignUpApplyElder(
  browser: Browser,
  label: string,
  steps: JourneySteps,
  opts: {
    careType: "nurse" | "companion";
    serviceSlugs: string[];
    price?: number;
  },
): Promise<LiveProvider> {
  const { context, page, userId } = await signUpProviderViaPhone(browser);
  const fullName = `مقدم ${label} تجربة`;
  await applyCommonPersonal(page, fullName);
  await pwExpect(page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("radio", { name: /كبار السن/ })
    .first()
    .click();
  await pickZone(page);
  if (opts.careType === "companion") {
    await page.locator("#apply-services").getByRole("radio", { name: /مرافق/ }).click();
  } else {
    await page.locator("#apply-services").getByRole("radio", { name: /ممرض/ }).click();
  }
  for (const slug of opts.serviceSlugs) {
    const svc = await serviceBySlug(slug);
    const box = page.locator("#apply-services").getByRole("checkbox", { name: svc.name_ar });
    if (await box.count()) await box.click();
  }
  await page.locator("#apply-gender").getByRole("button", { name: "أنثى" }).click();
  await steps.snap(page, "apply-elder-step2");
  await page.getByRole("button", { name: "التالي" }).click();
  await applyFinishSubmit(page, steps, "elder");
  await context.close();
  const account = await freshProviderSession(browser, userId, fullName);
  return { account, providerId: await providerIdFor(userId), fullName };
}

export async function providerSignUpApplyTeacher(
  browser: Browser,
  label: string,
  steps: JourneySteps,
  opts: { serviceSlug: string; mode: "online" | "in_person" | "both" },
): Promise<LiveProvider> {
  const { context, page, userId } = await signUpProviderViaPhone(browser);
  const fullName = `مدرس ${label} تجربة`;
  await applyCommonPersonal(page, fullName);
  await pwExpect(page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("radio", { name: /مدرس خصوصي/ })
    .first()
    .click();
  const modeLabel =
    opts.mode === "online" ? "أونلاين فقط" : opts.mode === "in_person" ? "في المنزل" : "الاثنان";
  await page.getByRole("button", { name: modeLabel, exact: true }).click();
  if (opts.mode !== "online") await pickZone(page);
  const svc = await serviceBySlug(opts.serviceSlug);
  const box = page.locator("#apply-services").getByRole("checkbox", { name: svc.name_ar });
  await box.click();
  const later = page.getByTestId("apply-price-later");
  if (await later.isVisible().catch(() => false)) {
    productFault(1073, "application still says teaching price is after submit");
  }
  await steps.snap(page, "apply-teacher-step2");
  await page.getByRole("button", { name: "التالي" }).click();
  await applyFinishSubmit(page, steps, "teacher");
  await context.close();
  const account = await freshProviderSession(browser, userId, fullName);
  return { account, providerId: await providerIdFor(userId), fullName };
}

export async function requestOnlineLessonFromTutor(
  page: Page,
  tutorName: string,
  childName: string,
  lessonType: string,
  steps: JourneySteps,
) {
  await page.goto("/online/tutors");
  await page
    .getByRole("group", { name: "نوع الحصة" })
    .getByRole("button", { name: lessonType, exact: true })
    .click();
  await page
    .getByRole("group", { name: "لمن الحجز؟" })
    .getByRole("button", { name: childName })
    .click();
  const card = page.getByRole("link", { name: new RegExp(tutorName) }).first();
  await pwExpect(card).toBeVisible({ timeout: 30_000 });
  await card.click();
  await page.getByRole("button", { name: /60 دقيقة/ }).click();
  await pickFreeLessonTime(page);
  await page.getByRole("button", { name: "اطلب حصة" }).click();
  await pwExpect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const bookingId = page.url().match(/lessons\/([0-9a-f-]{36})/)![1];
  await steps.snap(page, "lesson-requested");
  return bookingId;
}

export async function completeOnlineCardLesson(
  browser: Browser,
  tutor: LiveProvider,
  customer: LiveCustomer,
  bookingId: string,
  steps: JourneySteps,
) {
  await assertProviderHomeBookingTruth(
    browser,
    tutor.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  const tutorCtx = await openAsProvider(browser, tutor.account);
  await tutorCtx.page.goto(`/online/lessons/${bookingId}`);
  await tutorCtx.page.getByRole("button", { name: "اقبل الطلب", exact: true }).click();
  await pwExpect
    .poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 })
    .toBe("confirmed");
  await tutorCtx.context.close();
  await assertProviderHomeBookingTruth(
    browser,
    tutor.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  const tutorCtx2 = await openAsProvider(browser, tutor.account);
  await customer.page.goto(`/online/lessons/${bookingId}`);
  const panel = customer.page.getByRole("heading", { name: "ادفع ثمن الحصة" }).locator("xpath=..");
  await pwExpect(panel).toBeVisible({ timeout: 30_000 });
  await panel.getByRole("button", { name: /^(تأكيد|ادفع)/ }).click();
  const total = Number((await bookingRow(bookingId)).price_total);
  await payBookingCardIfNeeded(bookingId, total);
  await assertProviderHomeBookingTruth(
    browser,
    tutor.account,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-paid",
    "paid",
  );
  await lessonTakesPlaceOnline(bookingId);
  await customer.page.reload();
  await pwExpect(customer.page.getByText("مكتملة", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(customer.page, "lesson-completed");
  await rateOnlineLesson(customer.page, bookingId, steps);
  await tutorCtx2.page.goto("/pro/earnings");
  const { data: b } = await db
    .from("bookings")
    .select("price_provider_net")
    .eq("id", bookingId)
    .single();
  await pwExpect(
    tutorCtx2.page.getByText(money(Number(b!.price_provider_net))).first(),
  ).toBeVisible();
  await steps.snap(tutorCtx2.page, "tutor-earnings");
  await tutorCtx2.context.close();
}

async function lessonTakesPlaceOnline(bookingId: string) {
  const { db } = await import("../journeys/fixtures");
  const b = await bookingRow(bookingId);
  const dur = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
  const end = new Date(Date.now() - 20 * 60_000);
  const start = new Date(end.getTime() - dur);
  await db
    .from("bookings")
    .update({ start_at: start.toISOString(), end_at: end.toISOString() })
    .eq("id", bookingId);
  for (const participant of ["customer", "provider"]) {
    for (const [type, when] of [
      ["participant_joined", start.getTime() + 60_000],
      ["participant_left", end.getTime() - 60_000],
    ] as const) {
      await db.rpc("apply_livekit_session_webhook_event", {
        p_event_id: `wj-${bookingId}-${participant}-${type}`,
        p_booking_id: bookingId,
        p_event_type: type,
        p_participant: participant,
        p_event_at: new Date(when).toISOString(),
      });
    }
  }
  const resolved = await db.rpc("resolve_online_session_bookings");
  if (resolved.error) throw new Error(resolved.error.message);
}

async function rateOnlineLesson(page: Page, bookingId: string, steps: JourneySteps) {
  await page.goto(`/online/lessons/${bookingId}`);
  const card = page.getByTestId("lesson-rating");
  await card.getByRole("button", { name: "5 من 5 نجوم" }).click();
  await card.locator("textarea").fill("حصة ممتازة");
  await card.getByRole("button", { name: "إرسال التقييم" }).click();
  await pwExpect(card.getByText("شكرا لتقييمك")).toBeVisible({ timeout: 30_000 });
  await steps.snap(page, "lesson-rated");
}

export { egp, money, bookingRow, walletAvailable, shiftLessonStart, payBookingCardIfNeeded };
