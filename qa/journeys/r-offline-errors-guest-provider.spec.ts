/**
 * Journey (r): a lost connection, a failing server and a provider link opened by a guest.
 *
 *  - r1 the connection drops while a booking page loads: the customer sees «لا يوجد اتصال
 *    بالإنترنت», never «الحجز غير موجود», and the booking appears by itself afterwards.
 *  - r2 the server keeps failing: at most 3 requests and the error within about 10 seconds
 *    (it was 16 requests and about 41 seconds).
 *  - r3 a guest opens a provider link: the site header and the provider's name first, then a
 *    clear message in an area the provider does not serve, then the profile in one they do.
 *  - r5 offline, a tap on a page never opened keeps the current page with the offline message
 *    (it left the browser's own error page), and that page opens after reconnecting.
 *  - r4 a link to a provider who is hidden says the same as a link to nobody.
 */
import type { Page } from "@playwright/test";
import { test, expect, db, openAs, openAsProvider, snap, waitForHydration } from "./fixtures";
import { openAsCustomer } from "./payments-helpers";
import { approvedSitter, bookSitter, newInHomeCustomer } from "./inhome-helpers";

const OFFLINE = "لا يوجد اتصال بالإنترنت";
const BOOKING_NOT_FOUND = "الحجز غير موجود";
const PROVIDER_NOT_FOUND = "مقدم الخدمة غير موجود";
const BOOKING_HEADING = /في انتظار|بانتظار|طلبك/;

test.describe.configure({ mode: "serial" });

let sitter: Awaited<ReturnType<typeof approvedSitter>>;
let customer: Awaited<ReturnType<typeof newInHomeCustomer>>;
let bookingId: string;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  sitter = await approvedSitter(browser, "roffline");
  customer = await newInHomeCustomer("roffline");
  const { page, context } = await openAsCustomer(browser, customer);
  ({ bookingId } = await bookSitter(page, sitter.providerId, customer.kidName, "cash", "roffline"));
  await context.close();
});

const isBookingRead = (url: URL) =>
  url.pathname.endsWith("/rest/v1/bookings") && url.searchParams.get("id") === `eq.${bookingId}`;

test("r1. connection lost on a booking page: offline state, then the booking by itself", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { page, context } = await openAsCustomer(browser, customer);
  // Hold the booking's answer, cut the connection, then let the request fail with it.
  let drop: () => void = () => {};
  const dropped = new Promise<void>((resolve) => (drop = resolve));
  await page.route(isBookingRead, async (route) => {
    await dropped;
    await route.abort("internetdisconnected");
  });
  const asked = page.waitForRequest((request) => isBookingRead(new URL(request.url())));
  await page.goto(`/booking/${bookingId}`);
  await asked;
  await page.waitForLoadState("load");
  await context.setOffline(true);
  drop();

  await expect(page.getByText(OFFLINE).first()).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole("button", { name: "حاول مرة أخرى" }).first()).toBeVisible();
  await expect(page.getByText(BOOKING_NOT_FOUND)).toHaveCount(0);
  await snap(page, "r1-booking-offline");

  // Retry without a connection stays on the offline state.
  await page.getByRole("button", { name: "حاول مرة أخرى" }).first().click();
  await expect(page.getByText(OFFLINE).first()).toBeVisible();
  await expect(page.getByText(BOOKING_NOT_FOUND)).toHaveCount(0);

  await page.unroute(isBookingRead);
  await context.setOffline(false);
  await expect(page.getByText(BOOKING_HEADING).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(OFFLINE)).toHaveCount(0);
  await snap(page, "r1-booking-back-online");
  await context.close();
});

test("r2. a failing server: 3 requests at most and the error within about 10 seconds", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { page, context } = await openAsCustomer(browser, customer);
  let requests = 0;
  let firstAt = 0;
  await page.route(isBookingRead, async (route) => {
    requests += 1;
    firstAt ||= Date.now();
    await route.fulfill({
      status: 503,
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/json",
      body: JSON.stringify({ message: "upstream unavailable" }),
    });
  });
  await page.goto(`/booking/${bookingId}`);
  await expect(page.getByRole("button", { name: "حاول مرة أخرى" }).first()).toBeVisible({
    timeout: 60_000,
  });
  const ms = Date.now() - firstAt;
  await expect(page.getByText(BOOKING_NOT_FOUND)).toHaveCount(0);
  expect({ requests, withinTenSeconds: ms <= 11_000 }, `error after ${ms} ms`).toEqual({
    requests: 3,
    withinTenSeconds: true,
  });
  await snap(page, "r2-booking-server-error");
  await context.close();
});

const TAPS = [
  { from: "/home", links: ["/bookings", "/profile", "/messages"], who: "customer" },
  { from: "/pro", links: ["/pro/bookings", "/pro/profile"], who: "provider" },
  { from: "/online", links: ["/online/tutors"], who: "guest" },
] as const;

for (const { from, links, who } of TAPS) {
  test(`r5. offline taps from ${from} (${who}): the page stays, then opens after reconnecting`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    for (const link of links) {
      const { page, context } =
        who === "customer"
          ? await openAsCustomer(browser, customer)
          : who === "provider"
            ? await openAsProvider(browser, sitter.account)
            : await openAs(browser, "anon");
      await page.goto(from);
      const tap = page.locator(`a[href="${link}"]:visible`).first();
      await expect(tap).toBeVisible({ timeout: 30_000 });
      await waitForHydration(page);
      await page.waitForLoadState("networkidle");
      await context.setOffline(true);
      await tap.click();
      await expect(page.getByText(OFFLINE).first()).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${from}$`));
      await expect(tap).toBeVisible();
      await page.getByRole("button", { name: "حاول مرة أخرى" }).last().click();
      await expect(page.getByText(OFFLINE).first()).toBeVisible();
      await snap(page, `r5-offline-tap${link.replaceAll("/", "-")}`);
      await context.setOffline(false);
      await expect(page).toHaveURL(new RegExp(`${link}(\\?|$)`), { timeout: 20_000 });
      await expect(page.getByText(OFFLINE)).toHaveCount(0);
      await context.close();
    }
  });
}

async function noSidewaysScroll(page: Page) {
  const [scroll, client] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(scroll, "no sideways scroll").toBeLessThanOrEqual(client);
}

for (const width of [360, 390]) {
  test(`r3. guest on a provider link at ${width}px: header and name, area not served, area served`, async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { data: served } = await db
      .from("zone_providers")
      .select("zone_id")
      .eq("provider_id", sitter.providerId);
    const servedIds = (served ?? []).map((z) => z.zone_id as string);
    const { data: zones } = await db.from("zones").select("id").eq("is_active", true);
    const otherZone = (zones ?? [])
      .map((z) => z.id as string)
      .find((id) => !servedIds.includes(id));
    expect(otherZone, "the stack has an area this sitter does not serve").toBeTruthy();

    const { page, context } = await openAs(browser, "anon");
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/provider/${sitter.providerId}`);
    const name = page.getByRole("heading", { name: sitter.account.fullName });
    const book = page.getByRole("button", { name: /احجز مع/ });
    await expect(name).toBeVisible();
    await expect(page.getByTestId("site-account-link")).toBeVisible();
    await expect(page.getByTestId("guest-zone-picker")).toBeVisible();
    await expect(book).toHaveCount(0);
    await noSidewaysScroll(page);
    await snap(page, `r3-${width}-guest-before-area`);

    await page.locator("#guest-zone").selectOption(otherZone!);
    await expect(page.getByText(/غير متاحة في هذه المنطقة/)).toBeVisible();
    await expect(name).toBeVisible();
    await expect(page.getByText(PROVIDER_NOT_FOUND)).toHaveCount(0);
    await noSidewaysScroll(page);
    await snap(page, `r3-${width}-guest-area-not-served`);

    await page.locator("#guest-zone").selectOption(servedIds[0]);
    await expect(book).toBeVisible();
    await expect(name).toBeVisible();
    await expect(page.getByTestId("site-account-link")).toBeVisible();
    await noSidewaysScroll(page);
    await snap(page, `r3-${width}-guest-area-served`);
    await context.close();
  });
}

test("r4. a hidden provider and a provider that does not exist look the same to a guest", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const hide = await db.from("providers").update({ is_active: false }).eq("id", sitter.providerId);
  expect(hide.error).toBeNull();
  const { page, context } = await openAs(browser, "anon");
  for (const id of [sitter.providerId, "00000000-0000-4000-8000-000000000000"]) {
    await page.goto(`/provider/${id}`);
    await expect(page.getByText(PROVIDER_NOT_FOUND)).toBeVisible();
    await expect(page.getByTestId("site-account-link")).toBeVisible();
    await expect(page.getByText(sitter.account.fullName)).toHaveCount(0);
    await expect(page.getByTestId("guest-zone-picker")).toHaveCount(0);
  }
  await context.close();
});
