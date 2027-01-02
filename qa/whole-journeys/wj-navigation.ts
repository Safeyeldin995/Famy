/**
 * UI-only navigation for whole journeys (#1075). Direct URLs after the first page of a role
 * are not used except where the product offers no in-app path (product fault).
 */
import type { Locator, Page } from "@playwright/test";
import { expect as pwExpect } from "@playwright/test";
import { loadedBookingDays } from "../journeys/fixtures";
import type { JourneySteps } from "./wj-fixtures";
import { recordKnownFault } from "./wj-known-faults";

const FIRST_PAGES = /^\/(|home|pro|admin)(\/|$)/;

async function dismissSonnerToasts(page: Page) {
  for (let round = 0; round < 6; round += 1) {
    const toasts = page.locator("[data-sonner-toast]");
    const n = await toasts.count();
    if (n === 0) return;
    for (let i = 0; i < n; i += 1) {
      const close = toasts.nth(i).locator("button").first();
      if (await close.isVisible().catch(() => false)) {
        await close.click({ force: true }).catch(() => {});
      }
    }
    await page.keyboard.press("Escape");
    await toasts
      .first()
      .waitFor({ state: "hidden", timeout: 10_000 })
      .catch(() => {});
  }
}

async function clickCustomerNav(page: Page, locator: Locator) {
  await dismissSonnerToasts(page);
  await locator.click({ timeout: 30_000 });
}

export function assertAllowedPath(page: Page, path: string) {
  if (FIRST_PAGES.test(path)) return;
  if (
    /^\/(login|otp|setup|pro\/apply|category\/|provider\/|book\/|booking\/|online\/|search)/.test(
      path,
    )
  )
    return;
  throw new Error(`whole journey navigated to disallowed direct path: ${path}`);
}

/** Admin lands on /admin once, then reaches the provider review screen by tapping. */
async function adminOpenJoinApplications(page: Page) {
  await page.goto("/admin");
  await pwExpect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  const join = page.getByRole("link", { name: "طلبات الانضمام" }).first();
  try {
    await pwExpect(join).toBeVisible({ timeout: 5_000 });
  } catch {
    const menu = page.getByRole("button", { name: "فتح القائمة" });
    await pwExpect(menu).toBeVisible({ timeout: 15_000 });
    await menu.click();
    await pwExpect(join).toBeVisible({ timeout: 15_000 });
  }
  await join.click();
  await pwExpect(page).toHaveURL(/\/admin\/providers/, { timeout: 30_000 });
}

export async function adminOpenProviderReview(
  page: Page,
  providerName: string,
  steps: JourneySteps,
) {
  await adminOpenJoinApplications(page);
  const main = page.getByRole("main");
  const listSearch = main.getByPlaceholder("ابحث بالاسم أو الهاتف أو المدينة…");
  await pwExpect(listSearch.first()).toBeVisible({ timeout: 30_000 });
  await listSearch.first().fill(providerName);
  // At 390px the desktop table is hidden; pending providers are phone cards (`li`).
  const row = main.locator('li[data-testid="admin-row"]').filter({ hasText: providerName });
  await pwExpect(row.first()).toBeVisible({ timeout: 45_000 });
  await row.first().getByRole("link", { name: "مراجعة الطلب" }).click();
  await pwExpect(page.getByRole("heading", { level: 1, name: providerName })).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(page, "admin-review");
}

function providerProfileBookCtaLabel(providerName: string): RegExp {
  const firstName = providerName.split(/\s+/).filter(Boolean)[0] ?? providerName;
  const escaped = firstName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`احجز مع\\s+${escaped}`);
}

/** Customer on provider profile starts in-home booking (no /book/$id URL). */
export async function startInHomeBookingFromProfile(
  page: Page,
  providerName: string,
  steps: JourneySteps,
) {
  await pwExpect(page).toHaveURL(/\/provider\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const bookLabel = providerProfileBookCtaLabel(providerName);
  const book = page
    .getByRole("button", { name: bookLabel })
    .or(page.getByRole("link", { name: bookLabel }))
    .or(page.getByRole("button", { name: /احجز مع/ }))
    .or(page.getByRole("link", { name: /احجز مع/ }))
    .first();
  await pwExpect(book).toBeVisible({ timeout: 30_000 });
  await book.click();
  await pwExpect(page.getByRole("button", { name: "اختر الموعد" })).toBeVisible({
    timeout: 30_000,
  });
  await steps.snap(page, "booking-start");
}

/** Customer role home via bottom nav («الرئيسية»), not a typed URL mid-journey. */
export async function customerGoRoleHome(page: Page, steps: JourneySteps) {
  let path = new URL(page.url()).pathname;
  if (/\/home(\?|$|\/)/.test(path)) {
    await steps.snap(page, "customer-home");
    return;
  }
  const homeTab = page.getByRole("link", { name: "الرئيسية", exact: true });
  const goHomeTab = async () => {
    await pwExpect(homeTab, "bottom nav الرئيسية leads to /home").toBeVisible({
      timeout: 30_000,
    });
    await clickCustomerNav(page, homeTab);
    await pwExpect(page).toHaveURL(/\/home/, { timeout: 30_000 });
    await steps.snap(page, "customer-home");
  };
  // Booking detail is PhoneFrame-only (no bottom nav); return to list first.
  if (/^\/booking\/[0-9a-f-]{36}/.test(path)) {
    const backToList = page.locator('a[href="/bookings"]').first();
    await pwExpect(backToList, "booking detail back to /bookings").toBeVisible({ timeout: 30_000 });
    await backToList.click();
    await pwExpect(page).toHaveURL(/\/bookings/, { timeout: 30_000 });
    path = new URL(page.url()).pathname;
  }
  if (await homeTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await goHomeTab();
    return;
  }
  if (path === "/bookings" || path.startsWith("/bookings/")) {
    await goHomeTab();
    return;
  }
  const backToProfile = page.getByRole("link", { name: "رجوع" });
  if (await backToProfile.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await backToProfile.click();
    await pwExpect(page).toHaveURL(/\/(profile|bookings)/, { timeout: 30_000 });
    if (/\/bookings/.test(new URL(page.url()).pathname)) {
      await goHomeTab();
      return;
    }
    await goHomeTab();
    return;
  }

  // Website «أطفالي» opens /online/students (no app bottom nav); return to profile then home tab.
  if (/\/online\//.test(page.url())) {
    await page.goBack();
    await pwExpect(page).toHaveURL(/\/profile/, { timeout: 30_000 });
    await pwExpect(homeTab, "bottom nav الرئيسية leads to /home").toBeVisible({ timeout: 30_000 });
    await clickCustomerNav(page, homeTab);
    await pwExpect(page).toHaveURL(/\/home/, { timeout: 30_000 });
    await steps.snap(page, "customer-home");
    return;
  }

  const profileTab = page.getByRole("link", { name: "حسابي", exact: true });
  if (await profileTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await clickCustomerNav(page, profileTab);
    await pwExpect(page).toHaveURL(/\/profile/, { timeout: 30_000 });
    await pwExpect(homeTab).toBeVisible({ timeout: 30_000 });
    await clickCustomerNav(page, homeTab);
    await pwExpect(page).toHaveURL(/\/home/, { timeout: 30_000 });
    await steps.snap(page, "customer-home");
    return;
  }

  await pwExpect(homeTab, "bottom nav الرئيسية leads to /home").toBeVisible({ timeout: 30_000 });
  await clickCustomerNav(page, homeTab);
  await pwExpect(page).toHaveURL(/\/home/, { timeout: 30_000 });
  await steps.snap(page, "customer-home");
}

export async function customerOpenProfileFromNav(page: Page, steps: JourneySteps) {
  await customerGoRoleHome(page, steps);
  const profileTab = page.getByRole("link", { name: "حسابي", exact: true });
  await pwExpect(profileTab, "bottom nav حسابي leads to /profile").toBeVisible({
    timeout: 30_000,
  });
  await clickCustomerNav(page, profileTab);
  await pwExpect(page).toHaveURL(/\/profile/, { timeout: 30_000 });
  await steps.snap(page, "customer-profile");
}

/** Public online surface when signed-in home/category has no online path (#1074 fallback). */
export async function openOnlineTutorsViaPublicSite(page: Page, steps: JourneySteps) {
  if (!/\/online/.test(page.url())) {
    await page.goto("/online");
    await page.waitForLoadState("domcontentloaded");
  }
  const bookNew = page.getByRole("link", { name: "احجز حصة جديدة" });
  if (await bookNew.isVisible({ timeout: 12_000 }).catch(() => false)) {
    await bookNew.click();
  } else {
    const browse = page.getByRole("link", { name: "تصفح المدرسين" });
    if (await browse.isVisible({ timeout: 8_000 }).catch(() => false)) {
      await browse.click();
    } else {
      await steps.snap(page, "online-fallback-tutors-url");
      await page.goto("/online/tutors");
    }
  }
  await pwExpect(page).toHaveURL(/\/online\/tutors/, { timeout: 30_000 });
  await steps.snap(page, "online-tutors-public");
}

const CUSTOMER_HOME_BOOKING_CTAS = /^(تفاصيل الحجز|تأكيد الوصول|نعم، انتهت)$/;

export async function customerOpenBookingFromHome(page: Page, steps: JourneySteps) {
  await customerGoRoleHome(page, steps);
  const cardCta = page.getByTestId("home-active-booking").getByRole("link").first();
  const namedCta = page
    .getByRole("link", { name: CUSTOMER_HOME_BOOKING_CTAS })
    .or(page.getByRole("button", { name: CUSTOMER_HOME_BOOKING_CTAS }));
  const open = (await cardCta.isVisible({ timeout: 5_000 }).catch(() => false))
    ? cardCta
    : namedCta.first();
  await pwExpect(open, "customer home active-booking CTA").toBeVisible({ timeout: 30_000 });
  await open.click();
  await pwExpect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await steps.snap(page, "customer-booking-from-home");
}

/** Completed/cancelled visits are not on the home active card — only in «الحجوزات». */
export async function assertCustomerHomeHasNoActiveBooking(page: Page, steps: JourneySteps) {
  await customerGoRoleHome(page, steps);
  await pwExpect(page.getByTestId("home-active-booking")).toHaveCount(0);
  await steps.snap(page, "customer-home-no-active-booking");
}

export async function customerOpenBookingFromBookingsTab(
  page: Page,
  steps: JourneySteps,
  opts: { bookingId: string; listTab?: "completed" | "upcoming" | "cancelled" },
) {
  const bookingsTab = page.getByRole("link", { name: "الحجوزات", exact: true });
  if (!(await bookingsTab.isVisible({ timeout: 3_000 }).catch(() => false))) {
    await customerGoRoleHome(page, steps);
  }
  await pwExpect(bookingsTab, "bottom nav الحجوزات").toBeVisible({ timeout: 30_000 });
  await clickCustomerNav(page, bookingsTab);
  await pwExpect(page).toHaveURL(/\/bookings/, { timeout: 30_000 });
  await pwExpect(page.locator(".animate-pulse").first())
    .toBeHidden({ timeout: 45_000 })
    .catch(() => {});
  const tabLabels = { upcoming: "قادمة", completed: "السجل", cancelled: "ملغاة" } as const;
  const listTab = opts.listTab ?? "completed";
  if (listTab !== "upcoming") {
    const tabBtn = page.getByRole("button", { name: tabLabels[listTab], exact: true });
    await pwExpect(tabBtn, `bookings tab «${tabLabels[listTab]}»`).toBeVisible({ timeout: 30_000 });
    await tabBtn.click();
    await pwExpect(page.locator(".animate-pulse").first())
      .toBeHidden({ timeout: 45_000 })
      .catch(() => {});
  }
  const link = page.locator(`a[href="/booking/${opts.bookingId}"]`).first();
  await pwExpect(link, "bookings list row for booking").toBeVisible({ timeout: 30_000 });
  await link.click();
  await pwExpect(page).toHaveURL(new RegExp(`/booking/${opts.bookingId.replace(/-/g, "\\-")}`), {
    timeout: 30_000,
  });
  await steps.snap(page, "customer-booking-from-bookings");
}

export async function customerOpenOnlineLessonFromHome(page: Page, steps: JourneySteps) {
  await customerGoRoleHome(page, steps);
  const card = page
    .getByRole("link", { name: /تفاصيل|الحصة/ })
    .or(page.getByTestId("home-active-booking"))
    .first();
  try {
    await pwExpect(card).toBeVisible({ timeout: 8_000 });
    await card.click();
  } catch {
    const picture = await steps.snap(page, "fault-home-lesson-card-missing");
    recordKnownFault(
      steps,
      1074,
      "signed-in home has no active online lesson card; opening via الحجوزات tab",
      picture,
    );
    const bookingsTab = page.getByRole("link", { name: "الحجوزات", exact: true });
    await pwExpect(bookingsTab, "bottom nav الحجوزات").toBeVisible({ timeout: 30_000 });
    await bookingsTab.click();
    const lessonRow = page
      .getByRole("link")
      .filter({ has: page.locator("text=/حصة|أونلاين/") })
      .first();
    await pwExpect(lessonRow, "bookings list online lesson row").toBeVisible({ timeout: 30_000 });
    await lessonRow.click();
  }
  await pwExpect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await steps.snap(page, "customer-lesson-from-nav");
}

/** Home → teaching door → online mode → tutor list (no /online/tutors cold start). */
export async function openOnlineTutorsFromHomeDoor(
  page: Page,
  door: "quran" | "languages",
  steps: JourneySteps,
) {
  await customerGoRoleHome(page, steps);
  const doorEl = page.getByTestId(`home-door-${door}`);
  await pwExpect(doorEl, `home door ${door}`).toBeVisible({ timeout: 30_000 });
  await doorEl.click();
  const picker = page.getByTestId("category-delivery-mode");
  if ((await picker.count()) === 0) {
    const picture = await steps.snap(page, "fault-1074-no-online-picker");
    recordKnownFault(
      steps,
      1074,
      "signed-in customer cannot choose online mode from category; using public /online",
      picture,
    );
    await openOnlineTutorsViaPublicSite(page, steps);
    return;
  }
  await picker.getByRole("button", { name: "أونلاين", exact: true }).click();
  await steps.snap(page, `category-online-${door}`);
}

async function waitForOnlineTutorSearch(page: Page) {
  await page
    .waitForResponse(
      (r) =>
        (r.url().includes("search_marketplace_providers") ||
          r.url().includes("guest_search_online_tutors")) &&
        r.request().method() === "POST" &&
        r.status() === 200,
      { timeout: 45_000 },
    )
    .catch(() => {});
}

/**
 * /online/tutors (and some category-online lists) need lesson filters before a new tutor card
 * shows — same as journey d3. No-op on in-category lists without filter groups.
 */
export async function prepareOnlineTutorListFilters(
  page: Page,
  opts: {
    lessonType: string;
    childName?: string;
    language?: string;
    level?: string;
  },
) {
  if (!/\/online\/tutors/.test(page.url()) && !/\/category\//.test(page.url())) return;

  const typeGroup = page.getByRole("group", { name: "نوع الحصة" });
  if (await typeGroup.isVisible({ timeout: 5_000 }).catch(() => false)) {
    const search = waitForOnlineTutorSearch(page);
    await typeGroup.getByRole("button", { name: opts.lessonType, exact: true }).click();
    await search;
  }

  if (opts.childName) {
    const learners = page.getByRole("group", { name: "لمن الحجز؟" });
    if (await learners.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const childBtn = learners
        .getByRole("button", { name: opts.childName, exact: true })
        .or(learners.getByRole("button", { name: new RegExp(opts.childName) }))
        .first();
      if (await childBtn.isVisible({ timeout: 8_000 }).catch(() => false)) {
        const search = waitForOnlineTutorSearch(page);
        await childBtn.click();
        await search;
      }
    }
  }

  if (opts.language) {
    const langGroup = page.getByRole("group", { name: "اللغة" });
    if (await langGroup.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const langBtn = langGroup
        .getByRole("button", { name: opts.language, exact: true })
        .or(langGroup.getByRole("button", { name: new RegExp(opts.language) }))
        .first();
      if (await langBtn.isVisible({ timeout: 8_000 }).catch(() => false)) {
        const search = waitForOnlineTutorSearch(page);
        await langBtn.click();
        await search;
      }
    }
  }

  if (opts.level) {
    const levelGroup = page.getByRole("group", { name: "المستوى" });
    if (await levelGroup.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const levelBtn = levelGroup
        .getByRole("button", { name: opts.level, exact: true })
        .or(levelGroup.getByRole("button", { name: new RegExp(opts.level) }))
        .first();
      if (await levelBtn.isVisible({ timeout: 8_000 }).catch(() => false)) {
        const search = waitForOnlineTutorSearch(page);
        await levelBtn.click();
        await search;
      }
    }
  }

  await page
    .locator(".animate-pulse")
    .first()
    .isHidden({ timeout: 45_000 })
    .catch(() => {});
}

export async function openOnlineTutorProfileFromCategory(
  page: Page,
  tutorName: string,
  steps: JourneySteps,
): Promise<boolean> {
  const card = page.getByRole("link").filter({ hasText: tutorName }).first();
  try {
    await pwExpect(card).toBeVisible({ timeout: 45_000 });
  } catch {
    const picture = await steps.snap(page, "fault-1073-missing-tutor");
    recordKnownFault(steps, 1073, "approved tutor missing from online category list", picture);
    return false;
  }
  await card.click();
  await pwExpect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await steps.snap(page, "online-tutor-profile");
  return true;
}

export async function startOnlineLessonRequestFromTutorPage(
  page: Page,
  childName: string,
  lessonType: string,
  steps: JourneySteps,
) {
  await page
    .getByRole("button", { name: /^احجز مع / })
    .or(page.getByRole("link", { name: /^احجز مع / }))
    .first()
    .click();
  await pwExpect(page).toHaveURL(/\/request/, { timeout: 30_000 });
  await page
    .getByRole("group", { name: "نوع الحصة" })
    .getByRole("button", { name: lessonType, exact: true })
    .click();
  await page
    .getByRole("group", { name: "لمن الحجز؟" })
    .getByRole("button", { name: childName })
    .click();
  await page.getByRole("button", { name: /60 دقيقة/ }).click();
  const days = await loadedBookingDays(page);
  let pick = 3;
  while (pick < 12 && (await days.nth(pick).isDisabled())) pick += 1;
  await days.nth(pick).click();
  await page.locator(".booking-times button:enabled").first().click();
  await page.getByRole("button", { name: "اطلب حصة" }).click();
  await pwExpect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/, { timeout: 60_000 });
  await steps.snap(page, "lesson-requested");
  return page.url().match(/lessons\/([0-9a-f-]{36})/)![1];
}

export async function providerAcceptPendingOnHome(
  proPage: Page,
  customerName: string,
  steps: JourneySteps,
) {
  const home = proPage.locator("[data-pro-home]");
  const accept = home
    .getByRole("article")
    .filter({ hasText: customerName })
    .getByRole("button", { name: "اقبل الطلب", exact: true });
  if (!(await accept.isVisible().catch(() => false))) {
    await proPage.goto("/pro");
  }
  await pwExpect(accept).toBeVisible({ timeout: 30_000 });
  await accept.click();
  await steps.snap(proPage, "provider-accepted-on-home");
}

export async function providerOpenBookingFromHome(
  proPage: Page,
  customerName: string,
  steps: JourneySteps,
) {
  await proPage.goto("/pro");
  const row = proPage
    .getByRole("link")
    .filter({ hasText: customerName })
    .or(proPage.getByRole("article").filter({ hasText: customerName }).getByRole("link"))
    .first();
  await row.click();
  await pwExpect(proPage).toHaveURL(/\/pro\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await steps.snap(proPage, "provider-booking-detail");
}

export async function tutorAcceptOnHomeOrLesson(
  proPage: Page,
  bookingId: string,
  steps: JourneySteps,
  fromLessonList = false,
) {
  await proPage.goto("/pro");
  const onHome = proPage.getByRole("button", { name: "اقبل الطلب", exact: true }).first();
  try {
    await pwExpect(onHome).toBeVisible({ timeout: 8_000 });
    await onHome.click();
    await steps.snap(proPage, "tutor-accepted-home");
    return;
  } catch {
    // accept control not on provider home — use الحجوزات path below
  }
  if (!fromLessonList) {
    const picture = await steps.snap(proPage, "fault-1074-accept-not-on-home");
    recordKnownFault(
      steps,
      1074,
      "provider cannot accept online lesson from home; using الحجوزات instead",
      picture,
    );
  }
  await proPage.getByRole("link", { name: "الحجوزات" }).click();
  await proPage
    .getByRole("link")
    .filter({ hasText: bookingId.slice(0, 8) })
    .first()
    .click();
  await proPage.getByRole("button", { name: "اقبل الطلب", exact: true }).click();
  await steps.snap(proPage, "tutor-accepted-jobs");
}
