/**
 * «Admin day»: an operator's day on the real admin screens.
 *
 * This first part covers getting around: every sidebar item and its tabs, the
 * phone menu, and global search by phone (01…, +20…, Arabic digits), by name
 * and by booking code. The actions on each page are added with the page.
 */
import { test, expect, seed, snap } from "./fixtures";
import { LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";
import { ADMIN_NAV } from "../../src/components/admin/adminNavConfig";
import ar from "../../src/lib/i18n/locales/ar";
import { openAdmin, settle } from "./admin-helpers";

const label = (key: string) =>
  key.split(".").reduce((node: any, part) => node?.[part], ar as any) as string;
const exactly = (text: string) => new RegExp(`^${text}( \\d+\\+?)?$`);

test("the sidebar reaches every group, item and tab, and never scrolls inside itself", async ({ browser }) => {
  test.setTimeout(240_000);
  const { context, page, errors } = await openAdmin(browser, { width: 1280, height: 720 });
  await page.goto("/admin");
  await settle(page);
  const sidebar = page.getByRole("complementary");
  for (const title of ["يحتاج قرارك", "التشغيل", "المال", "النمو", "الإعدادات"]) {
    await expect(sidebar.getByText(title, { exact: true }).first()).toBeVisible();
  }
  const scrolls = await sidebar.evaluate((aside) =>
    [aside, ...Array.from(aside.querySelectorAll("*"))].filter(
      (el) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY),
    ).length,
  );
  expect(scrolls, "boxes scrolling inside the sidebar").toBe(0);
  await expect(sidebar.getByRole("link", { name: exactly("أعطال النظام والسجل") })).toBeInViewport();

  for (const group of ADMIN_NAV) {
    for (const section of group.sections) {
      const title = label(section.labelKey);
      await sidebar.getByRole("link", { name: exactly(title) }).click();
      await expect.poll(() => new URL(page.url()).pathname).toBe(section.tabs[0].to);
      await settle(page);
      await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
      await expect(sidebar.getByRole("link", { name: exactly(title) })).toHaveAttribute("aria-current", "page");
      if (section.tabs.length < 2) continue;
      expect(section.tabs.length).toBeLessThanOrEqual(5);
      const tabs = page.getByRole("main").getByRole("navigation", { name: title, exact: true });
      for (const tab of section.tabs) {
        const link = tabs.getByRole("link", { name: exactly(label(tab.labelKey)) });
        await link.click();
        await expect.poll(() => new URL(page.url()).pathname).toBe(tab.to);
        await settle(page);
        await expect(link).toHaveAttribute("aria-current", "page");
      }
    }
  }
  expect(errors.readErrors().console, "no console errors").toEqual([]);
  await context.close();
});

test("on a phone the menu button opens the same sidebar and closes after choosing", async ({ browser }) => {
  const { context, page } = await openAdmin(browser, { width: 390, height: 844 });
  await page.goto("/admin");
  await settle(page);
  await expect(page.getByRole("complementary")).toBeHidden();
  await page.getByRole("button", { name: "فتح القائمة" }).click();
  const menu = page.getByRole("dialog");
  await snap(page, "admin-day-phone-menu");
  await menu.getByRole("link", { name: exactly("المحافظ") }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "المحافظ" })).toBeVisible();
  await context.close();
});

const arabicDigits = (value: string) => value.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
const phone = LOCAL_CI_USERS.customer.phone;

const SEARCHES = [
  { what: "a local phone number (01…)", query: phone },
  { what: "an international phone number (+20…)", query: `+20${phone.slice(1)}` },
  { what: "a phone number typed with Arabic digits", query: arabicDigits(phone) },
  { what: "a name", query: LOCAL_CI_USERS.customer.fullName },
];

for (const search of SEARCHES) {
  test(`global search finds the customer by ${search.what}`, async ({ browser }) => {
    const { context, page } = await openAdmin(browser);
    await page.goto("/admin");
    await settle(page);
    await page.getByPlaceholder("ابحث برقم الهاتف أو الاسم أو رقم الحجز").fill(search.query);
    await page.getByRole("button", { name: new RegExp(LOCAL_CI_USERS.customer.fullName) }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/customer/${seed.users.customer}`));
    await expect(page.getByRole("main").getByText(LOCAL_CI_USERS.customer.fullName).first()).toBeVisible();
    await context.close();
  });
}

test("global search finds a booking by its code and opens it", async ({ browser }) => {
  const bookingId = seed.bookings.upcoming_paid.bookingId;
  const code = bookingId.replace(/-/g, "").slice(0, 6).toUpperCase();
  const { context, page } = await openAdmin(browser);
  await page.goto("/admin");
  await settle(page);
  await page.getByPlaceholder("ابحث برقم الهاتف أو الاسم أو رقم الحجز").fill(`#${code}`);
  await page.getByRole("link", { name: new RegExp(code) }).first().click();
  await expect(page).toHaveURL(new RegExp(`/admin/bookings\\?booking=${bookingId}`));
  await expect(page.getByRole("main").getByText(LOCAL_CI_USERS.customer.fullName).first()).toBeVisible();
  await context.close();
});
