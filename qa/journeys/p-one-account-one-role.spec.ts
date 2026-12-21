/**
 * Journey (p): one account, one role (Product Owner rule, 21 Dec 2026).
 *
 * Production complaint: signed in with an admin-only account, the website still
 * offered booking everywhere (the landing «احجز حصة أونلاين», the service cards,
 * the /online student home, the tutor list and profile) and the customer area
 * («إضافة فرد من العائلة», wallet, lessons), and only said «الحجز متاح لحسابات
 * العملاء فقط» after the tap. A provider account had the same problem.
 *
 * Covered here:
 *  - p1 admin: no booking button anywhere it browses, one «لوحة الإدارة» entry
 *    instead, and every customer page opened by link goes to /admin (and stays).
 *  - p2 provider (tutor): the same with «لوحتي» → /pro.
 *  - p3 customer: booking buttons and the customer pages work as before.
 *  - p4 guest: booking buttons and service cards are there, as before.
 *  - p5 an admin never sees a booking button once their area link is shown
 *    (no flash after the page becomes interactive).
 */
import type { Page } from "@playwright/test";
import { test, expect, openAs, seed, waitForHydration } from "./fixtures";
import { LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";

const START_BOOKING = "احجز حصة أونلاين";
const BOOKING_CTA = "[data-booking-cta]";
const WORKSPACE_ENTRY = '[data-testid="account-workspace-entry"]';

/** Customer pages a non-customer account may open by a link, a bookmark or the back button. */
const CUSTOMER_DEEP_LINKS = (providerId: string) => [
  "/online/tutors",
  `/online/tutors/${providerId}/request`,
  "/search",
  "/category/babysitting",
  `/book/${providerId}`,
  "/family-members",
  "/family-members/new",
  "/profile",
  "/bookings",
  "/addresses",
  "/favorites",
  "/online/lessons",
  "/online/wallet",
  "/online/students",
  "/home",
];

async function expectNoBookingOffer(page: Page) {
  await expect(page.locator(BOOKING_CTA)).toHaveCount(0);
  await expect(page.getByRole("link", { name: START_BOOKING })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^احجز/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^احجز/ })).toHaveCount(0);
  await expect(page.locator('a[href$="/online/tutors"]')).toHaveCount(0);
  await expect(page.locator('a[href$="/request"]')).toHaveCount(0);
}

/** Opens each customer page and expects to land on the account's own area, and to stay there. */
async function expectDeepLinksGoTo(page: Page, links: string[], area: RegExp) {
  for (const link of links) {
    await page.goto(link);
    await expect(page, `${link} should go to the account's own area`).toHaveURL(area, {
      timeout: 20_000,
    });
  }
  // No loop between the area and a public page.
  await page.waitForTimeout(3_000);
  await expect(page).toHaveURL(area);
}

test("p1. an admin is never offered booking or customer pages, and gets «لوحة الإدارة»", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const { context, page } = await openAs(browser, "admin");

  // Landing: no booking button, no service card link, one entry to the admin area.
  await page.goto("/");
  await waitForHydration(page);
  const heroEntry = page.locator(`main ${WORKSPACE_ENTRY}`);
  await expect(heroEntry).toHaveText("لوحة الإدارة");
  await expect(heroEntry).toHaveAttribute("href", "/admin");
  await expect(page.getByTestId("site-account-link")).toHaveText("لوحة الإدارة");
  await expectNoBookingOffer(page);
  await expect(page.locator('a[data-testid^="landing-door-"]')).toHaveCount(0);
  await expect(page.getByTestId("landing-door-babysitting")).toBeVisible();
  await expect(page.getByTestId("landing-sticky-book-bar")).toHaveCount(0);

  // /online: the public explanation with «لوحة الإدارة», no student home, no booking.
  await page.goto("/online");
  await waitForHydration(page);
  await expect(page.locator(`main ${WORKSPACE_ENTRY}`)).toHaveText("لوحة الإدارة");
  await expect(page.getByRole("link", { name: "لوحة الإدارة" }).first()).toBeVisible();
  await expectNoBookingOffer(page);
  await expect(page.getByRole("link", { name: "حصصي" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "المحفظة" })).toHaveCount(0);

  // A tutor's public profile (shared link): readable, without a booking button.
  await page.goto(`/online/tutors/${seed.providerId}`);
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: new RegExp(LOCAL_CI_USERS.tutor.fullName) })).toBeVisible();
  await expect(page.locator(`main ${WORKSPACE_ENTRY}`).first()).toHaveAttribute("href", "/admin");
  await expectNoBookingOffer(page);
  await expect(page.getByText("الحجز متاح لحسابات العملاء فقط")).toHaveCount(0);

  // Customer pages opened by link go to the admin area.
  await expectDeepLinksGoTo(page, CUSTOMER_DEEP_LINKS(seed.providerId), /\/admin(\/|\?|$)/);
  await context.close();
});

test("p2. a provider (tutor) is never offered booking or customer pages, and gets «لوحتي»", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const { context, page } = await openAs(browser, "tutor");

  await page.goto("/");
  await waitForHydration(page);
  const heroEntry = page.locator(`main ${WORKSPACE_ENTRY}`);
  await expect(heroEntry).toHaveText("لوحتي");
  await expect(heroEntry).toHaveAttribute("href", "/pro");
  await expect(page.getByTestId("site-account-link")).toHaveText("لوحتي");
  await expectNoBookingOffer(page);
  await expect(page.locator('a[data-testid^="landing-door-"]')).toHaveCount(0);

  // /online for a tutor is their tutor home (requests), never the tutor list.
  await page.goto("/online");
  await waitForHydration(page);
  await expect(page.getByRole("link", { name: "طلبات واردة" }).first()).toBeVisible();
  await expectNoBookingOffer(page);

  await expectDeepLinksGoTo(page, CUSTOMER_DEEP_LINKS(seed.langProviderId), /\/pro(\/|\?|$)/);
  await context.close();
});

test("p3. a customer still books: booking buttons and customer pages work", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await openAs(browser, "customer");

  await page.goto("/");
  await waitForHydration(page);
  await expect(page.locator(WORKSPACE_ENTRY)).toHaveCount(0);
  await expect(page.getByTestId("site-account-link")).toHaveText("حسابي");
  await expect(page.locator('a[data-testid="landing-door-babysitting"]')).toBeVisible();
  await page.locator(`main ${BOOKING_CTA}:visible`).first().click();
  await expect(page).toHaveURL(/\/online\/?$/);

  await page.goto("/online/tutors");
  await expect(
    page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.tutor.fullName) }).first(),
  ).toBeVisible();

  await page.goto(`/online/tutors/${seed.providerId}`);
  await expect(page.locator('a[href$="/request"]').first()).toBeAttached();

  for (const path of ["/online/students", "/family-members", "/online/wallet"]) {
    await page.goto(path);
    await waitForHydration(page);
    await page.waitForTimeout(1_500);
    await expect(page, `${path} stays open for a customer`).toHaveURL(new RegExp(`${path}$`));
  }
  await context.close();
});

test("p4. a guest still sees the booking buttons and the service cards", async ({ browser }) => {
  test.setTimeout(60_000);
  const { context, page } = await openAs(browser, "anon");
  await page.goto("/");
  await waitForHydration(page);
  await expect(page.locator(`main ${BOOKING_CTA}:visible`).first()).toBeVisible();
  await expect(page.getByTestId("site-account-link")).toHaveText("تسجيل الدخول");
  await expect(page.locator('a[data-testid="landing-door-babysitting"]')).toBeVisible();
  await expect(page.locator(WORKSPACE_ENTRY)).toHaveCount(0);

  await page.goto("/online/tutors");
  await expect(
    page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.tutor.fullName) }).first(),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/online\/tutors/);
  await context.close();
});

test("p5. once the admin area link shows, no booking button ever shows on the landing", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const { context, page } = await openAs(browser, "admin");
  // Every frame: is a booking button visible, is the admin entry visible.
  await page.addInitScript(() => {
    const w = window as unknown as { __ctaFrames: { booking: boolean; workspace: boolean }[] };
    w.__ctaFrames = [];
    const visible = (selector: string) =>
      Array.from(document.querySelectorAll(selector)).some((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        const style = getComputedStyle(el as HTMLElement);
        return r.width > 0 && r.height > 0 && style.visibility !== "hidden";
      });
    const tick = () => {
      if (document.documentElement.dataset.hydrated === "true") {
        w.__ctaFrames.push({
          booking: visible("[data-booking-cta]"),
          workspace: visible('[data-testid="account-workspace-entry"]'),
        });
      }
      if (w.__ctaFrames.length < 600) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto("/");
  await expect(page.locator(`main ${WORKSPACE_ENTRY}`)).toBeVisible();
  await page.waitForTimeout(2_000);
  const frames = await page.evaluate(
    () => (window as unknown as { __ctaFrames: { booking: boolean; workspace: boolean }[] }).__ctaFrames,
  );
  const firstWorkspace = frames.findIndex((f) => f.workspace);
  expect(firstWorkspace, "the admin entry shows").toBeGreaterThanOrEqual(0);
  const bookingAfter = frames.slice(firstWorkspace).filter((f) => f.booking).length;
  expect(bookingAfter, "no booking button after the admin entry").toBe(0);
  expect(frames.filter((f) => f.booking && f.workspace)).toHaveLength(0);
  await context.close();
});
