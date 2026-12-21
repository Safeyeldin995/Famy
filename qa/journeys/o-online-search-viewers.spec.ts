/**
 * Journey (o): who may search online tutors, and what everyone else sees.
 *
 * Production bug (21 Dec 2026): the Product Owner, signed in with an admin-only
 * account, started from the landing page («احجز حصة أونلاين» → /online →
 * «تصفح المدرسين» → /online/tutors) and got the generic «حدث خطأ ما». The page
 * called the customer-only RPC search_marketplace_providers, which refuses
 * anyone who is not a customer (42501 'Customer identity required', HTTP 403),
 * and react-query retried and re-polled the refusal every 1–5 s.
 *
 * Covered here:
 *  - o1 admin: the landing entry leads to a clear «الحجز متاح لحسابات العملاء فقط»
 *    on the directory and on a tutor profile, no generic error, and the
 *    customer-only RPCs are never asked again and again (at most once each).
 *  - o2 tutor (provider) account: the tutor notice, no generic error, no loop.
 *  - o3 customer whose search matches nobody: the real empty state, no error.
 *  - o4 guest: the public tutor list, and never a call to the customer-only RPC.
 */
import type { Page } from "@playwright/test";
import { test, expect, openAs, seed, snap } from "./fixtures";
import { LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";

const GENERIC_ERROR = "حدث خطأ ما";
const CUSTOMER_ONLY = "الحجز متاح لحسابات العملاء فقط";
const CUSTOMER_RPCS = ["search_marketplace_providers", "marketplace_provider_details"] as const;

/** Counts calls to the customer-only RPCs and their HTTP statuses. */
function watchCustomerRpcs(page: Page) {
  const calls: { fn: string; status: number }[] = [];
  page.on("response", (response) => {
    const url = response.url();
    const fn = CUSTOMER_RPCS.find((name) => url.includes(`/rest/v1/rpc/${name}`));
    if (fn) calls.push({ fn, status: response.status() });
  });
  return {
    calls,
    count: (fn: (typeof CUSTOMER_RPCS)[number]) => calls.filter((c) => c.fn === fn).length,
  };
}

/** Long enough for react-query's retries (1 s, 2 s, 4 s) and two 5 s polls. */
const LOOP_WINDOW_MS = 12_000;

test("o1. an admin who opens online booking sees that booking is for customers, with no request loop", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await openAs(browser, "admin");
  const rpcs = watchCustomerRpcs(page);

  // The landing page's online entry, the way the Product Owner went.
  await page.goto("/");
  await page.getByRole("link", { name: "احجز حصة أونلاين" }).first().click();
  await expect(page).toHaveURL(/\/online\/?$/);
  await page.locator('a[href$="/online/tutors"]:visible').first().click();
  await expect(page).toHaveURL(/\/online\/tutors/);

  await page.waitForTimeout(LOOP_WINDOW_MS);
  expect(rpcs.count("search_marketplace_providers"), JSON.stringify(rpcs.calls)).toBeLessThanOrEqual(1);
  await expect(page.getByText(GENERIC_ERROR)).toHaveCount(0);
  await expect(page.getByText(CUSTOMER_ONLY)).toBeVisible();
  await expect(page.getByRole("button", { name: "تسجيل الخروج" })).toBeVisible();
  await snap(page, "o1-admin-online-tutors");

  // A tutor profile link (shared or bookmarked) says the same.
  await page.goto(`/online/tutors/${seed.providerId}`);
  await page.waitForTimeout(LOOP_WINDOW_MS / 2);
  expect(rpcs.count("marketplace_provider_details"), JSON.stringify(rpcs.calls)).toBeLessThanOrEqual(1);
  await expect(page.getByText(GENERIC_ERROR)).toHaveCount(0);
  await expect(page.getByText(CUSTOMER_ONLY)).toBeVisible();
  await context.close();
});

test("o2. a tutor account on the online directory sees the tutor notice, not an error loop", async ({ browser }) => {
  test.setTimeout(60_000);
  const { context, page } = await openAs(browser, "tutor");
  const rpcs = watchCustomerRpcs(page);
  await page.goto("/online/tutors");
  await page.waitForTimeout(LOOP_WINDOW_MS);
  expect(rpcs.count("search_marketplace_providers"), JSON.stringify(rpcs.calls)).toBeLessThanOrEqual(1);
  await expect(page.getByText(GENERIC_ERROR)).toHaveCount(0);
  await expect(page.getByText("أنت مسجل بحساب مدرس")).toBeVisible();
  await context.close();
});

test("o3. a customer whose search matches no tutor sees the empty state, not an error", async ({ browser }) => {
  test.setTimeout(60_000);
  const { context, page, errors } = await openAs(browser, "customer");
  const rpcs = watchCustomerRpcs(page);
  await page.goto("/online/tutors");
  // The customer search really answers: the seeded tutor is listed first.
  await expect(page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.tutor.fullName) }).first()).toBeVisible();
  expect(rpcs.calls.every((c) => c.status === 200), JSON.stringify(rpcs.calls)).toBe(true);

  await page.getByRole("searchbox").fill("لا يوجد اسم مثل هذا");
  await expect(page.getByText("لا يوجد مدرسون لهذا الاختيار الآن")).toBeVisible();
  await expect(page.getByText(GENERIC_ERROR)).toHaveCount(0);
  await expect(page.getByText(CUSTOMER_ONLY)).toHaveCount(0);
  const { network } = errors.readErrors();
  expect(network, "no failed requests").toEqual([]);
  await context.close();
});

test("o4. a guest browses the public tutor list and never calls the customer-only search", async ({ browser }) => {
  test.setTimeout(60_000);
  const { context, page } = await openAs(browser, "anon");
  const rpcs = watchCustomerRpcs(page);
  await page.goto("/online");
  await page.getByRole("link", { name: "تصفح المدرسين" }).first().click();
  await expect(page).toHaveURL(/\/online\/tutors/);
  await expect(page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.tutor.fullName) }).first()).toBeVisible();
  await page.waitForTimeout(LOOP_WINDOW_MS / 2);
  await expect(page.getByText(GENERIC_ERROR)).toHaveCount(0);
  await expect(page.getByText(CUSTOMER_ONLY)).toHaveCount(0);
  expect(rpcs.calls, "a guest never calls the customer-only RPCs").toEqual([]);
  await context.close();
});
