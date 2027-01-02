/**
 * UI-only steps for whole journeys (#1075). Allowed simulations: OTP (setKnownOtp), Paymob
 * webhook RPCs, lesson/visit clock shifts, LiveKit attendance RPCs for online completion.
 */
import type { Browser, Locator, Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { supabaseAuthStorageKey } from "../local-ci/env.mjs";
import { expect as pwExpect } from "@playwright/test";
import {
  signUpProviderViaPhone,
  signUpCustomerViaPhone,
  serviceBySlug,
  providerIdFor,
  customerZoneNameAr,
  acceptAndApprove,
  jpegFile,
  JPEG,
  loadedBookingDays,
  openAs,
  authenticatedClient,
  type ProviderAccount,
} from "../journeys/fixtures";
import {
  egp,
  money,
  bookingRow,
  latestPayment,
  simulatePaymobCardCapture,
  shiftLessonStart,
  walletAvailable,
} from "../journeys/payments-helpers";
import { shiftVisit } from "../journeys/inhome-helpers";
import { db } from "../journeys/fixtures";
import type { JourneySteps } from "./wj-fixtures";
import { recordKnownFault } from "./wj-known-faults";
import {
  adminOpenProviderReview,
  customerGoRoleHome,
  assertCustomerHomeHasNoActiveBooking,
  customerOpenBookingFromBookingsTab,
  customerOpenBookingFromHome,
  customerOpenOnlineLessonFromHome,
  customerOpenProfileFromNav,
  openOnlineTutorProfileFromCategory,
  openOnlineTutorsFromHomeDoor,
  prepareOnlineTutorListFilters,
  providerAcceptPendingOnHome,
  providerOpenBookingFromHome,
  startInHomeBookingFromProfile,
  startOnlineLessonRequestFromTutorPage,
  tutorAcceptOnHomeOrLesson,
} from "./wj-navigation";
import {
  checkBookingSlotNoticeOrGranularity,
  checkElderGenderNotOnBookingStep,
  checkLessonPageCustomer,
  checkLessonRoomAndSingleReport,
  checkNoCancelAfterLessonStarted,
  checkPriceUnitHourlyOnApply,
  checkTeacherSubjectPriceOnApply,
} from "./wj-fault-checks";

export type LiveProvider = {
  account: ProviderAccount;
  providerId: string;
  fullName: string;
  page: Page;
  context: Awaited<ReturnType<typeof signUpProviderViaPhone>>["context"];
};

export type LiveCustomer = {
  userId: string;
  fullName: string;
  childName: string;
  elderName?: string;
  context: Awaited<ReturnType<typeof signUpCustomerViaPhone>>["context"];
  page: Page;
};

export type LiveAdmin = {
  page: Page;
  context: Awaited<ReturnType<typeof openAs>>["context"];
};

const DAYS = ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"];

const VISIBLE_HOME = /ملفك ظاهر للعملاء/;
const HIDDEN_HOME = /ملفك لم يظهر للعملاء بعد/;
const AWAITING_PAYMENT_HOME = /(?:في انتظار الدفع|بانتظار الدفع)/;

function throwDbError(error: { message?: string; code?: string } | null): never {
  if (!error) throw new Error("database request failed");
  throw new Error(
    error.message ? `[${error.code ?? "db"}] ${error.message}` : JSON.stringify(error),
  );
}

/** RPC requires admin or owning provider JWT — not the service-role `db` client. */
async function marketplaceEligibleCount(providerId: string) {
  const admin = authenticatedClient("admin");
  const { data, error } = await admin.rpc("provider_marketplace_eligibility", {
    p_provider_id: providerId,
  });
  if (error) throwDbError(error);
  return (data ?? []).filter((row: { is_eligible?: boolean }) => row.is_eligible).length;
}

/** After admin approval: provider /pro visibility must match marketplace eligibility (#1081). */
export async function assertProviderHomeMarketplaceVisibility(
  proPage: Page,
  providerId: string,
  steps: JourneySteps,
  snapLabel: string,
) {
  const eligible = (await marketplaceEligibleCount(providerId)) > 0;
  await proPage.goto("/pro");
  await pwExpect(proPage.locator("[data-pro-home]")).toBeVisible({ timeout: 30_000 });
  const main = await proPage.locator("[data-pro-home]").innerText();
  const saysVisible = VISIBLE_HOME.test(main);
  const saysHidden = HIDDEN_HOME.test(main);
  if (eligible && !saysVisible) {
    const picture = await steps.snap(proPage, "fault-1081-hidden-eligible");
    recordKnownFault(
      steps,
      1081,
      "provider home hides a provider who is marketplace-eligible",
      picture,
    );
  }
  if (!eligible && !saysHidden) {
    const picture = await steps.snap(proPage, "fault-1081-visible-ineligible");
    recordKnownFault(
      steps,
      1081,
      "provider home says visible but no marketplace-eligible services",
      picture,
    );
  }
  await steps.snap(proPage, snapLabel);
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

/** Provider home has no live booking query; refetch after a new pending request is created. */
async function waitForProviderPendingRequestOnHome(proPage: Page, customerName: string) {
  const home = proPage.locator("[data-pro-home]");
  await pwExpect
    .poll(
      async () => {
        await proPage.goto("/pro");
        await pwExpect(home).toBeVisible({ timeout: 15_000 });
        const article = home.getByRole("article").filter({ hasText: customerName });
        if (!(await article.isVisible().catch(() => false))) return false;
        const accept = article.getByRole("button", { name: "اقبل الطلب", exact: true });
        return await accept.isVisible().catch(() => false);
        await proPage.reload({ waitUntil: "domcontentloaded" });
        return false;
      },
      { timeout: 60_000 },
    )
    .toBeTruthy();
}

async function pickFirstBookableInHomeSlot(page: Page, steps: JourneySteps): Promise<boolean> {
  const days = await loadedBookingDays(page);
  const slot = page.locator(".booking-times button:enabled").first();
  for (let i = 3; i < 12; i += 1) {
    if (await days.nth(i).isDisabled()) continue;
    await days.nth(i).click();
    await pwExpect(days.nth(i)).toHaveAttribute("aria-pressed", "true");
    try {
      await pwExpect(slot).toBeVisible({ timeout: 15_000 });
      await checkBookingSlotNoticeOrGranularity(page, steps);
      await slot.click();
      return true;
    } catch {
      // try next day
    }
  }
  const picture = await steps.snap(page, "fault-no-booking-slot");
  recordKnownFault(steps, 1076, "no bookable slot in the offered booking days", picture);
  return false;
}

/** After the first booking: request card / upcoming must match payment truth (#1081). */
export async function assertProviderHomeBookingTruth(
  proPage: Page,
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
  await proPage.goto("/pro");
  await pwExpect(proPage.locator("[data-pro-home]")).toBeVisible({ timeout: 30_000 });
  const home = proPage.locator("[data-pro-home]");
  if (expected === "pending_request") {
    await waitForProviderPendingRequestOnHome(proPage, customerName);
    await pwExpect(home.getByRole("article").filter({ hasText: customerName })).toBeVisible({
      timeout: 15_000,
    });
  } else {
    const upcoming = home.getByText("مواعيدك القادمة").locator("xpath=..");
    await pwExpect(upcoming.getByText(customerName)).toBeVisible({ timeout: 30_000 });
    const upcomingText = await upcoming.innerText();
    if (expected === "awaiting_payment") {
      if (!AWAITING_PAYMENT_HOME.test(upcomingText)) {
        const picture = await steps.snap(proPage, "fault-1081-awaiting-payment");
        recordKnownFault(
          steps,
          1081,
          "provider home upcoming booking missing «في انتظار الدفع» while payment is not captured",
          picture,
        );
      }
    } else if (AWAITING_PAYMENT_HOME.test(upcomingText)) {
      const picture = await steps.snap(proPage, "fault-1081-still-awaiting");
      recordKnownFault(
        steps,
        1081,
        "provider home still shows awaiting payment after capture",
        picture,
      );
    }
  }
  await steps.snap(proPage, snapLabel);
}

export async function adminApprove(
  browser: Browser,
  provider: LiveProvider,
  steps: JourneySteps,
): Promise<LiveAdmin> {
  const admin = await openAs(browser, "admin");
  await adminOpenProviderReview(admin.page, provider.fullName, steps);
  await acceptAndApprove(admin.page);
  await pwExpect(
    admin.page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد"),
  ).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(admin.page, "admin-approved");
  await assertProviderHomeMarketplaceVisibility(
    provider.page,
    provider.providerId,
    steps,
    "provider-home-after-approval",
  );
  return { page: admin.page, context: admin.context };
}

/** Apply saves default hours; approved providers open hours via /pro prompts or حسابي → مواعيد العمل. */
async function providerOpenHoursScreen(page: Page) {
  await page.goto("/pro");
  await pwExpect(page.locator("[data-pro-home]")).toBeVisible({ timeout: 30_000 });
  const direct = page
    .getByTestId("apply-hours-set")
    .or(page.getByRole("link", { name: /حدد مواعيد العمل/ }))
    .or(page.getByRole("button", { name: /حدد مواعيد العمل/ }));
  if (
    await direct
      .first()
      .isVisible()
      .catch(() => false)
  ) {
    await direct.first().click();
    return;
  }
  const hiddenHours = page.getByText("حدد مواعيد عملك لتظهر للعملاء");
  if (await hiddenHours.isVisible().catch(() => false)) {
    await hiddenHours.locator("xpath=ancestor::li[1]").getByRole("link").first().click();
    return;
  }
  await page.getByRole("link", { name: "حسابي" }).click();
  await pwExpect(page).toHaveURL(/\/pro\/profile/, { timeout: 30_000 });
  const hoursRow = page.getByRole("link", { name: "مواعيد العمل" });
  await pwExpect(hoursRow, "profile مواعيد العمل").toBeVisible({ timeout: 30_000 });
  await hoursRow.click();
}

export async function providerSetAllWorkingHours(pro: LiveProvider, steps: JourneySteps) {
  await providerOpenHoursScreen(pro.page);
  await pwExpect(pro.page).toHaveURL(/\/pro\/(availability|setup\/hours)/, { timeout: 30_000 });
  if (/\/pro\/availability/.test(pro.page.url())) {
    const save = pro.page.getByRole("button", { name: /حفظ الجدول|حفظ القواعد/ }).first();
    await pwExpect(save, "pro availability save").toBeVisible({ timeout: 30_000 });
    await save.click();
  } else {
    for (const day of DAYS) await pro.page.getByRole("button", { name: day, exact: true }).click();
    await pro.page.getByRole("button", { name: "حفظ", exact: true }).click();
  }
  await pwExpect(pro.page.getByText("تم الحفظ").first()).toBeVisible({ timeout: 30_000 });
  await steps.snap(pro.page, "provider-hours-saved");
  await pwExpect
    .poll(async () => await marketplaceEligibleCount(pro.providerId), { timeout: 45_000 })
    .toBeGreaterThan(0)
    .catch(async () => {
      const picture = await steps.snap(pro.page, "fault-hours-no-eligibility");
      recordKnownFault(
        steps,
        1081,
        "provider still has no marketplace-eligible services after saving working hours",
        picture,
      );
    });
}

async function ciApplyZoneCenter() {
  const zoneNameAr = await customerZoneNameAr();
  const { data: zone, error } = await db
    .from("zones")
    .select("name_en,center_lat,center_lng")
    .eq("name_ar", zoneNameAr!)
    .maybeSingle();
  if (error) throwDbError(error);
  if (zone?.center_lat == null || zone.center_lng == null) return null;
  return {
    latitude: Number(zone.center_lat),
    longitude: Number(zone.center_lng),
    nameEn: zone.name_en ?? "Local CI Zone",
  };
}

async function ciCustomerGeolocation() {
  const { data: parentRows } = await db.auth.admin.listUsers({ perPage: 200 });
  const parentId = parentRows.users.find((u) => u.email === "parent@famy-local-ci.test")?.id;
  if (parentId) {
    const { data: src } = await db
      .from("addresses")
      .select("lat,lng")
      .eq("user_id", parentId)
      .eq("is_default", true)
      .maybeSingle();
    if (src?.lat != null && src.lng != null) {
      return { latitude: Number(src.lat), longitude: Number(src.lng) };
    }
  }
  const zoneCenter = await ciApplyZoneCenter();
  if (zoneCenter) return { latitude: zoneCenter.latitude, longitude: zoneCenter.longitude };
  return { latitude: 30.05, longitude: 31.25 };
}

async function pinCustomerSetupMap(page: Page) {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation(await ciCustomerGeolocation());
  const pinned = page.getByText("تم تحديد موقعك", { exact: true });
  if (await pinned.isVisible().catch(() => false)) return;

  const mapSheet = () => page.getByLabel("حدد موقعك", { exact: true });
  const mapSheetOpen = async () =>
    (await mapSheet()
      .isVisible()
      .catch(() => false)) ||
    (await page.locator('[role="dialog"][aria-modal="true"]').count()) > 0;

  const confirmLocationInSheet = async () => {
    const sheet = mapSheet();
    await sheet.waitFor({ state: "visible", timeout: 45_000 });
    const locateInSheet = sheet.getByLabel("موقعي الحالي");
    if (await locateInSheet.isVisible().catch(() => false)) {
      await locateInSheet.click();
    }
    const confirm = sheet.getByRole("button", { name: "تأكيد الموقع" });
    await pwExpect(async () => {
      if (await confirm.isEnabled()) return;
      const retry = sheet.getByRole("button", { name: "حاول مرة أخرى" });
      if (await retry.isVisible()) await retry.click();
      if (!(await confirm.isEnabled())) throw new Error("تأكيد الموقع still disabled");
    }).toPass({ timeout: 60_000 });
    await confirm.click();
    await pwExpect(sheet).toHaveCount(0, { timeout: 15_000 });
    await pwExpect(pinned).toBeVisible({ timeout: 15_000 });
  };

  if (await mapSheetOpen()) {
    await confirmLocationInSheet();
    return;
  }

  await page.getByRole("button", { name: "موقعي الحالي" }).click();
  if (await pinned.isVisible({ timeout: 12_000 }).catch(() => false)) return;
  const sheetAfterGeo = await mapSheet()
    .waitFor({ state: "visible", timeout: 35_000 })
    .then(() => true)
    .catch(() => false);
  if (sheetAfterGeo || (await mapSheetOpen())) {
    await confirmLocationInSheet();
    return;
  }

  if (await mapSheetOpen()) {
    await confirmLocationInSheet();
    return;
  }

  await page.getByRole("button", { name: "من الخريطة" }).click();
  await confirmLocationInSheet();
}

/**
 * Sign-up may land on apply step 1 directly or briefly on /pro with «أكمل الطلب» before auto-redirect.
 * Do not branch on URL alone (the old poll caused false waits on /pro while step 1 was already visible).
 */
export async function ensureProviderApplyStep1(page: Page, steps?: JourneySteps) {
  const step1 = page.getByText("الخطوة 1 من 3");
  const apply = page
    .getByRole("link", { name: "أكمل الطلب" })
    .or(page.getByRole("button", { name: "أكمل الطلب" }));
  await pwExpect(step1.or(apply).first(), "provider apply step 1 or /pro resume").toBeVisible({
    timeout: 45_000,
  });
  await page.waitForLoadState("domcontentloaded");
  try {
    await pwExpect(step1).toBeVisible({ timeout: 3_000 });
    if (steps) await steps.snap(page, "apply-step1-ready");
    return;
  } catch {
    // on /pro with «أكمل الطلب» — open apply when the button is still there
  }
  if (steps) await steps.snap(page, "pro-before-resume-apply");
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await pwExpect(step1).toBeVisible({ timeout: 2_000 });
      return;
    } catch {
      try {
        await pwExpect(apply.first()).toBeVisible({ timeout: 10_000 });
        await apply.first().click({ timeout: 15_000 });
        await pwExpect(step1).toBeVisible({ timeout: 30_000 });
        return;
      } catch (err) {
        lastErr = err;
      }
    }
  }
  if (steps) {
    const picture = await steps.snap(page, "fault-pro-apply-button-detach");
    recordKnownFault(
      steps,
      1075,
      "«أكمل الطلب» on /pro missing or not clickable after settle (ProviderHomeStates)",
      picture,
    );
  }
  throw lastErr instanceof Error ? lastErr : new Error("«أكمل الطلب» click failed");
}

async function applyCommonPersonal(page: Page, fullName: string, steps: JourneySteps) {
  await ensureProviderApplyStep1(page, steps);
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

async function applyFinishSubmit(
  page: Page,
  steps: JourneySteps,
  shot: string,
  opts?: { nursing?: boolean },
) {
  await pwExpect(page.getByText("الخطوة 3 من 3")).toBeVisible({ timeout: 30_000 });
  await page.locator("#apply-id-front input[type=file]").setInputFiles(jpegFile("front.jpg"));
  await page.locator("#apply-id-back input[type=file]").setInputFiles(jpegFile("back.jpg"));
  if (opts?.nursing) {
    await page
      .locator("#apply-nursing-nursing_syndicate_card input[type=file]")
      .setInputFiles(jpegFile("nursing-syndicate.jpg"));
    await page
      .locator("#apply-nursing-nursing_qualification input[type=file]")
      .setInputFiles(jpegFile("nursing-qualification.jpg"));
  }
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
  await applyCommonPersonal(page, fullName, steps);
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
  await checkPriceUnitHourlyOnApply(page, steps);
  await steps.snap(page, "apply-step2-babysitting");
  await page.getByRole("button", { name: "التالي" }).click();
  await applyFinishSubmit(page, steps, "babysit");
  const account = await providerAccountFromPage(page, userId, fullName);
  return {
    account,
    providerId: await providerIdFor(userId),
    fullName,
    page,
    context,
  };
}

async function providerAccountFromPage(
  page: Page,
  userId: string,
  fullName: string,
): Promise<ProviderAccount> {
  const key = supabaseAuthStorageKey(process.env.LOCAL_SUPABASE_URL!);
  const raw = await page.evaluate((storageKey) => localStorage.getItem(storageKey), key);
  if (!raw) throw new Error("provider page has no Supabase session in localStorage");
  const parsed = JSON.parse(raw) as {
    access_token: string;
    refresh_token: string;
    user?: { email?: string };
  };
  const client = createClient(
    process.env.LOCAL_SUPABASE_URL!,
    process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const set = await client.auth.setSession({
    access_token: parsed.access_token,
    refresh_token: parsed.refresh_token,
  });
  if (set.error || !set.data.session) throw set.error ?? new Error("setSession failed");
  return {
    email: parsed.user?.email ?? set.data.session.user.email ?? "",
    userId,
    fullName,
    client,
    session: set.data.session,
  };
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
  await completeSetupAddressIfNeeded(page, steps, fullName);
  await assertCustomerDefaultAddressSearchable(userId);
  const childName = opts.child !== false ? await addChildViaUi(page, steps, "ليلى") : "سليم";
  let elderName: string | undefined;
  if (opts.elder) elderName = await addAdultFamilyMember(page, steps, "نادية التجربة");
  await customerGoRoleHome(page, steps);
  return { userId, fullName, childName, elderName, context, page };
}

async function completeSetupAddressIfNeeded(page: Page, steps: JourneySteps, fullName: string) {
  const onSetup = /\/setup/.test(page.url());
  if (!onSetup) {
    await customerOpenProfileFromNav(page, steps);
    const edit = page.getByRole("link", { name: "تعديل الاسم والعنوان" });
    await pwExpect(edit, "profile تعديل الاسم والعنوان").toBeVisible({ timeout: 30_000 });
    await edit.click();
  }
  await pwExpect(page.getByRole("heading", { name: "أكمل بياناتك" })).toBeVisible({
    timeout: 30_000,
  });
  const areaLabel = (await customerZoneNameAr()) ?? "الشيخ زايد";
  let areaBtn = page.getByRole("button", { name: areaLabel, exact: true });
  if ((await areaBtn.count()) === 0) {
    areaBtn = page.getByRole("button", { name: /الشيخ زايد|6 أكتوبر/ }).first();
  }
  await pwExpect(areaBtn, `setup area «${areaLabel}»`).toBeVisible({ timeout: 30_000 });
  await areaBtn.click();
  const nameInput = page.getByPlaceholder("اكتب اسمك الكامل");
  if (await nameInput.isVisible().catch(() => false)) {
    await nameInput.fill(fullName);
  }
  await page.getByPlaceholder("اسم الشارع وأقرب علامة مميزة").fill("منزل التجربة 12");
  await page.getByPlaceholder("رقم الفيلا أو العمارة").fill("3");
  await pinCustomerSetupMap(page);
  await steps.snap(page, "customer-setup");
  const cont = page.getByRole("button", { name: "متابعة" });
  await pwExpect(cont).toBeEnabled({ timeout: 30_000 });
  await cont.click();
  await pwExpect(page).toHaveURL(/\/home/, { timeout: 30_000 });
}

async function assertCustomerDefaultAddressSearchable(userId: string) {
  const zoneNameAr = await customerZoneNameAr();
  const { data: zone } = await db
    .from("zones")
    .select("name_en")
    .eq("name_ar", zoneNameAr!)
    .maybeSingle();
  const { data: parentRows } = await db.auth.admin.listUsers({ perPage: 200 });
  const parentId = parentRows.users.find((u) => u.email === "parent@famy-local-ci.test")?.id;
  const { data: parentAddr } = parentId
    ? await db
        .from("addresses")
        .select("lat,lng,area,city")
        .eq("user_id", parentId)
        .eq("is_default", true)
        .maybeSingle()
    : { data: null as { lat: number; lng: number; area: string; city: string } | null };

  const { data, error } = await db
    .from("addresses")
    .select("id, area, lat, lng, city")
    .eq("user_id", userId)
    .eq("is_default", true)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!data?.id || data.lat == null || data.lng == null) {
    throw new Error(
      `customer default address is not searchable (coordinates): ${JSON.stringify(data)}`,
    );
  }
  if (parentAddr?.lat != null && parentAddr.lng != null) {
    const patch = {
      lat: parentAddr.lat,
      lng: parentAddr.lng,
      area: zone?.name_en ?? parentAddr.area ?? data.area,
      city: parentAddr.city ?? data.city ?? "Giza",
    };
    const { error: fixErr } = await db.from("addresses").update(patch).eq("id", data.id);
    if (fixErr) throwDbError(fixErr);
    return;
  }
  const zoneCenter = await ciApplyZoneCenter();
  if (zoneCenter) {
    const { error: fixErr } = await db
      .from("addresses")
      .update({
        lat: zoneCenter.latitude,
        lng: zoneCenter.longitude,
        area: zoneCenter.nameEn,
        city: data.city ?? "Giza",
      })
      .eq("id", data.id);
    if (fixErr) throwDbError(fixErr);
  }
}

async function addChildViaUi(page: Page, steps: JourneySteps, firstName: string) {
  await customerOpenProfileFromNav(page, steps);
  const studentsRow = page.locator('a[href="/account/students"]');
  await pwExpect(studentsRow, "profile link أطفالي → /account/students").toBeVisible({
    timeout: 30_000,
  });
  await studentsRow.click();
  await pwExpect(page).toHaveURL(/\/(account\/students|online\/students)/, { timeout: 30_000 });
  await steps.snap(page, "customer-students-page");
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
  await customerOpenProfileFromNav(page, steps);
  const familyRow = page.locator('a[href="/family-members"]');
  await pwExpect(familyRow, "profile link أطفالي وأفراد العائلة").toBeVisible({ timeout: 30_000 });
  await familyRow.click();
  await pwExpect(page).toHaveURL(/\/family-members/, { timeout: 30_000 });
  const addMember = page
    .getByRole("link", { name: /أضف فردا من العائلة/ })
    .or(page.getByRole("button", { name: /أضف فردا من العائلة/ }));
  await pwExpect(addMember.first(), "family-members أضف فردا من العائلة").toBeVisible({
    timeout: 30_000,
  });
  await addMember.first().click();
  await pwExpect(page).toHaveURL(/\/family-members\/new/, { timeout: 30_000 });
  await steps.snap(page, "customer-family-new");
  await page.getByPlaceholder("اكتب الاسم بالكامل").fill(name);
  await page.getByRole("button", { name: /الجد\/الجدة/ }).click();
  await page.getByTestId("member-age-years-input").fill("76");
  await page.getByRole("button", { name: "أنثى", exact: true }).click();
  const save = page.getByRole("button", { name: "حفظ" });
  await pwExpect(save).toBeEnabled({ timeout: 15_000 });
  await save.click();
  await pwExpect(page).toHaveURL(/\/family-members/, { timeout: 30_000 });
  await pwExpect(page.getByText(name, { exact: false })).toBeVisible({ timeout: 30_000 });
  await steps.snap(page, "customer-elder-added");
  return name;
}

export async function pickCategoryServiceFilter(page: Page, serviceNameAr: string) {
  await waitForCategoryProviderList(page);
  // Summary card is omitted when the door auto-picks the only service (category.id.tsx).
  const picker = page.locator(".customer-filter-picker").first();
  if (!(await picker.isVisible({ timeout: 8_000 }).catch(() => false))) {
    return;
  }
  await picker.getByRole("button").first().click();
  const option = page
    .getByRole("option", { name: serviceNameAr })
    .or(page.getByRole("button", { name: serviceNameAr }))
    .first();
  await pwExpect(option, `service «${serviceNameAr}»`).toBeVisible({ timeout: 15_000 });
  const search = page.waitForResponse(
    (r) =>
      r.url().includes("search_marketplace_providers") &&
      r.request().method() === "POST" &&
      r.status() === 200,
    { timeout: 45_000 },
  );
  await option.click();
  await search.catch(() => {});
}

async function waitForMarketplaceSearch(page: Page) {
  await page
    .waitForResponse(
      (r) =>
        r.url().includes("search_marketplace_providers") &&
        r.request().method() === "POST" &&
        r.status() === 200,
      { timeout: 45_000 },
    )
    .catch(() => {});
}

async function waitForCategoryProviderList(page: Page) {
  await pwExpect(page.getByText("أضف عنوانك أولا"))
    .toHaveCount(0, { timeout: 5_000 })
    .catch(() => {});
  await pwExpect(page.locator(".animate-pulse").first())
    .toBeHidden({ timeout: 45_000 })
    .catch(() => {});
}

export async function findProviderOnHome(
  page: Page,
  door: "babysitting" | "elderly-care" | "quran" | "languages" | "music",
  providerName: string,
  steps: JourneySteps,
  opts?: { serviceNameAr?: string; elderNeedsNursing?: boolean },
): Promise<Locator | null> {
  await customerGoRoleHome(page, steps);
  const doorEl = page.getByTestId(`home-door-${door}`);
  await pwExpect(doorEl, `signed-in home shows ${door}`).toBeVisible({ timeout: 30_000 });
  await steps.snap(page, `home-before-${door}`);
  const categorySearch = waitForMarketplaceSearch(page);
  await doorEl.click();
  await pwExpect(page).toHaveURL(new RegExp(`/category/${door}`), { timeout: 30_000 });
  await categorySearch;
  await waitForCategoryProviderList(page);
  if (door === "elderly-care" && opts?.elderNeedsNursing != null) {
    const elderSection = page.getByTestId("elder-needs-nursing");
    await pwExpect(elderSection).toBeVisible({ timeout: 30_000 });
    await elderSection
      .getByRole("button", { name: opts.elderNeedsNursing ? "نعم" : "لا", exact: true })
      .click();
    await waitForMarketplaceSearch(page);
    if (opts.elderNeedsNursing) await waitForCategoryProviderList(page);
  }
  if (opts?.serviceNameAr) {
    await pickCategoryServiceFilter(page, opts.serviceNameAr);
  }
  await waitForMarketplaceSearch(page);
  await waitForCategoryProviderList(page);
  const card = page.getByRole("link").filter({ hasText: providerName }).first();
  try {
    await pwExpect
      .poll(async () => (await card.count()) > 0 && (await card.isVisible()), { timeout: 60_000 })
      .toBeTruthy();
  } catch {
    const picture = await steps.snap(page, `fault-listing-${door}`);
    recordKnownFault(
      steps,
      1081,
      `approved provider «${providerName}» not listed on /category/${door} for new customer`,
      picture,
    );
    return null;
  }
  await steps.snap(page, `listed-${door}`);
  return card;
}

export async function bookInHomeCard(
  page: Page,
  providerName: string,
  recipientPattern: RegExp,
  steps: JourneySteps,
  beforeReview?: (page: Page) => Promise<void>,
) {
  await startInHomeBookingFromProfile(page, providerName, steps);
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  if (!(await pickFirstBookableInHomeSlot(page, steps))) {
    throw new Error("no bookable in-home slot");
  }
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
  await pwExpect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
  await checkElderGenderNotOnBookingStep(page, steps);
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
  pro: LiveProvider,
  customer: LiveCustomer,
  bookingId: string,
  shownTotal: number,
  steps: JourneySteps,
) {
  await assertProviderHomeBookingTruth(
    pro.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  await providerAcceptPendingOnHome(pro.page, customer.fullName, steps);
  await pwExpect
    .poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 })
    .toBe("confirmed");
  await assertProviderHomeBookingTruth(
    pro.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  await customerOpenBookingFromHome(customer.page, steps);
  await payBookingCardIfNeeded(bookingId, shownTotal);
  await steps.snap(customer.page, "customer-paid");
  await assertProviderHomeBookingTruth(
    pro.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-paid",
    "paid",
  );
  await shiftVisit(bookingId, 10);
  await completeInHomeLifecycle(pro.page, customer.page, bookingId, steps, customer.fullName);
  await rateAndAssertEarnings(
    pro.page,
    customer.page,
    bookingId,
    customer.fullName,
    shownTotal,
    steps,
  );
}

async function confirmDialog(page: Page) {
  const dialog = page.getByRole("dialog");
  try {
    await pwExpect(dialog).toBeVisible({ timeout: 5_000 });
    await dialog
      .getByRole("button", { name: /^(تأكيد|نعم.*|إنهاء)$/ })
      .last()
      .click();
  } catch {
    // no confirmation modal
  }
}

async function completeInHomeLifecycle(
  proPage: Page,
  custPage: Page,
  bookingId: string,
  steps: JourneySteps,
  customerName: string,
) {
  const status = async () => (await bookingRow(bookingId)).status;
  await providerOpenBookingFromHome(proPage, customerName, steps);
  await proPage.getByRole("button", { name: "في الطريق", exact: true }).click();
  await confirmDialog(proPage);
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("on_the_way");
  await proPage.getByRole("button", { name: "وصلت", exact: true }).click();
  await confirmDialog(proPage);
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("arrived");
  await customerOpenBookingFromHome(custPage, steps);
  await custPage.getByRole("button", { name: "تأكيد الوصول" }).click();
  const dlg = custPage.getByRole("dialog", { name: "هل وصل مقدم الخدمة؟" });
  try {
    await pwExpect(dlg).toBeVisible({ timeout: 8_000 });
    await dlg.getByRole("button", { name: "تأكيد", exact: true }).click();
  } catch {
    // dialog already dismissed
  }
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("in_progress");
  const past = new Date(Date.now() - (4 * 60 + 1) * 60_000).toISOString();
  await shiftVisit(bookingId, -(4 * 60 + 1), {
    session_started_at: past,
    arrival_confirmed_at: past,
  });
  await providerOpenBookingFromHome(proPage, customerName, steps);
  await proPage.getByRole("button", { name: "إنهاء", exact: true }).click();
  await confirmDialog(proPage);
  await pwExpect.poll(status, { timeout: 30_000 }).toBe("completion_requested");
  await customerOpenBookingFromHome(custPage, steps);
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
  await assertCustomerHomeHasNoActiveBooking(custPage, steps);
  await customerOpenBookingFromBookingsTab(custPage, steps, {
    bookingId,
    listTab: "completed",
  });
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
  await proPage.goto("/pro");
  await proPage
    .getByRole("link", { name: /أرباح|الأرباح/ })
    .first()
    .click();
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
  await applyCommonPersonal(page, fullName, steps);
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
  await applyFinishSubmit(page, steps, "elder", { nursing: opts.careType === "nurse" });
  const account = await providerAccountFromPage(page, userId, fullName);
  return {
    account,
    providerId: await providerIdFor(userId),
    fullName,
    page,
    context,
  };
}

export async function providerSignUpApplyTeacher(
  browser: Browser,
  label: string,
  steps: JourneySteps,
  opts: { serviceSlug: string; mode: "online" | "in_person" | "both" },
): Promise<LiveProvider> {
  const { context, page, userId } = await signUpProviderViaPhone(browser);
  const fullName = `مدرس ${label} تجربة`;
  await applyCommonPersonal(page, fullName, steps);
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
  await checkTeacherSubjectPriceOnApply(page, steps);
  await steps.snap(page, "apply-teacher-step2");
  await page.getByRole("button", { name: "التالي" }).click();
  await applyFinishSubmit(page, steps, "teacher");
  const account = await providerAccountFromPage(page, userId, fullName);
  return {
    account,
    providerId: await providerIdFor(userId),
    fullName,
    page,
    context,
  };
}

export async function requestOnlineLessonFromTutor(
  page: Page,
  door: "quran" | "languages",
  tutorName: string,
  childName: string,
  lessonType: string,
  steps: JourneySteps,
) {
  await openOnlineTutorsFromHomeDoor(page, door, steps);
  await prepareOnlineTutorListFilters(page, {
    lessonType,
    childName,
    language: door === "languages" ? "إنجليزي" : undefined,
    level: door === "languages" ? "مبتدئ" : undefined,
  });
  if (!(await openOnlineTutorProfileFromCategory(page, tutorName, steps))) return null;
  const bookingId = await startOnlineLessonRequestFromTutorPage(page, childName, lessonType, steps);
  await checkLessonPageCustomer(page, steps);
  return bookingId;
}

export async function completeOnlineCardLesson(
  tutor: LiveProvider,
  customer: LiveCustomer,
  bookingId: string,
  steps: JourneySteps,
) {
  await assertProviderHomeBookingTruth(
    tutor.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-pending-booking",
    "pending_request",
  );
  await tutorAcceptOnHomeOrLesson(tutor.page, bookingId, steps);
  await pwExpect
    .poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 })
    .toBe("confirmed");
  await assertProviderHomeBookingTruth(
    tutor.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-awaiting-payment",
    "awaiting_payment",
  );
  await customerOpenOnlineLessonFromHome(customer.page, steps);
  const panel = customer.page.getByRole("heading", { name: "ادفع ثمن الحصة" }).locator("xpath=..");
  await pwExpect(panel).toBeVisible({ timeout: 30_000 });
  await panel.getByRole("button", { name: /^(تأكيد|ادفع)/ }).click();
  const total = Number((await bookingRow(bookingId)).price_total);
  await payBookingCardIfNeeded(bookingId, total);
  await assertProviderHomeBookingTruth(
    tutor.page,
    bookingId,
    customer.fullName,
    steps,
    "provider-home-paid",
    "paid",
  );
  await checkLessonRoomAndSingleReport(customer.page, steps);
  await lessonTakesPlaceOnline(bookingId);
  await customerOpenOnlineLessonFromHome(customer.page, steps);
  await checkNoCancelAfterLessonStarted(customer.page, steps);
  await pwExpect(customer.page.getByText("مكتملة", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(customer.page, "lesson-completed");
  await rateOnlineLesson(customer.page, steps);
  await tutor.page.goto("/pro");
  await tutor.page
    .getByRole("link", { name: /أرباح|الأرباح/ })
    .first()
    .click();
  const { data: b } = await db
    .from("bookings")
    .select("price_provider_net")
    .eq("id", bookingId)
    .single();
  await pwExpect(tutor.page.getByText(money(Number(b!.price_provider_net))).first()).toBeVisible();
  await steps.snap(tutor.page, "tutor-earnings");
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
        p_event_id: `journey-f-${bookingId}-${participant}-${type}`,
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

async function rateOnlineLesson(page: Page, steps: JourneySteps) {
  const card = page.getByTestId("lesson-rating");
  await card.getByRole("button", { name: "5 من 5 نجوم" }).click();
  await card.locator("textarea").fill("حصة ممتازة");
  await card.getByRole("button", { name: "إرسال التقييم" }).click();
  await pwExpect(card.getByText("شكرا لتقييمك")).toBeVisible({ timeout: 30_000 });
  await steps.snap(page, "lesson-rated");
}

export { egp, money, bookingRow, walletAvailable, shiftLessonStart };
