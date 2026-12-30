/**
 * Journey (s): signed-in customers reach online lessons from the customer home (#1074).
 */
import { test, expect, openAs, snap } from "./fixtures";
import {
  LOCAL_CI_CHILD,
  LOCAL_CI_LANGUAGES,
  LOCAL_CI_EMULATOR_USERS,
  LOCAL_CI_USERS,
} from "../local-ci/fixtures.mjs";
import type { Page } from "@playwright/test";

const langTutor = LOCAL_CI_USERS.langTutor.fullName;
const pianoTutor = LOCAL_CI_EMULATOR_USERS.musicTutor.fullName;
const quranTutor = LOCAL_CI_EMULATOR_USERS.quranTutor.fullName;
const sitter = LOCAL_CI_EMULATOR_USERS.sitter.fullName;

test.use({ viewport: { width: 390, height: 844 } });

async function delayCapabilitiesResponse(page: Page, ms = 1500) {
  await page.route("**/api/session/capabilities", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });
}

async function waitForDeliveryPickerReady(page: Page) {
  await expect(page.getByTestId("category-delivery-mode-pending")).toHaveCount(0, {
    timeout: 20_000,
  });
  await expect(page.getByTestId("category-delivery-mode")).toBeVisible();
}

async function waitForHomeOnlineEntryReady(page: Page) {
  await expect(page.getByTestId("home-online-lessons-pending")).toHaveCount(0, {
    timeout: 20_000,
  });
  await expect(page.getByTestId("home-online-lessons")).toBeVisible();
}

async function waitForCategoryProviderListReady(page: Page) {
  await waitForDeliveryPickerReady(page);
  await expect(page.locator("div.h-24.animate-pulse")).toHaveCount(0, { timeout: 30_000 });
}

async function waitForUiAnimationsToFinish(page: Page) {
  await page.waitForFunction(
    () =>
      typeof document !== "undefined" &&
      Array.from(document.getAnimations()).every(
        (animation) => animation.playState === "finished" || animation.playState === "idle",
      ),
  );
}

test("s1. signed-in customer reaches an online-only tutor from home and opens the request form", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await openAs(browser, "customer");
  await page.goto("/home");
  await waitForHomeOnlineEntryReady(page);
  await snap(page, "s1-home-390");

  await page.getByTestId("home-door-languages").click();
  await waitForCategoryProviderListReady(page);
  await expect(
    page.getByTestId("category-delivery-mode").getByRole("button", { name: "في المنزل" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("جرب الحصص الأونلاين").first()).toBeVisible({ timeout: 30_000 });
  await waitForUiAnimationsToFinish(page);
  await snap(page, "s1-category-inperson-390");

  await page.getByTestId("category-delivery-mode").getByRole("button", { name: "أونلاين" }).click();
  await expect(page.getByRole("link", { name: new RegExp(langTutor) }).first()).toBeVisible({
    timeout: 30_000,
  });
  await snap(page, "s1-category-online-390");

  await page
    .getByRole("link", { name: new RegExp(langTutor) })
    .first()
    .click();
  await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}(\/)?$/);
  await page.getByRole("button", { name: "القائمة" }).click();
  await expect(page.getByTestId("online-web-nav-customer-home")).toBeVisible();
  await expect(page.getByRole("link", { name: "الحصص الأونلاين" })).toBeVisible();
  await snap(page, "s1-online-menu-home-390");
  await page
    .getByRole("link", { name: /^احجز مع / })
    .first()
    .click();
  await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}\/request/);

  const forWhom = page.getByRole("group", { name: "لمن الحجز؟" });
  await forWhom.getByRole("button", { name: LOCAL_CI_CHILD.firstName }).click();
  await page
    .getByRole("button", { name: new RegExp(`${LOCAL_CI_LANGUAGES.durationMin} دقيقة`) })
    .click();
  const days = page.getByText("اختر اليوم").locator("xpath=..").getByRole("button");
  await days.nth(6).click();
  const times = page.getByText("اختر الموعد").locator("xpath=..").getByRole("button");
  await times.first().click();
  await page.getByRole("button", { name: "اطلب حصة" }).click();
  await expect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/);

  await context.close();
});

test("s2. babysitting shows no delivery choice; filters keep the online mode from a teaching door", async ({
  browser,
}) => {
  const { context, page } = await openAs(browser, "customer");
  await page.goto("/category/babysitting");
  await expect(page.getByTestId("category-delivery-mode")).toHaveCount(0);

  await page.goto("/category/languages?mode=online");
  await waitForCategoryProviderListReady(page);
  const categoryTutors = page.getByRole("link", { name: new RegExp(langTutor) });
  await expect(categoryTutors.first()).toBeVisible({ timeout: 30_000 });
  const categoryCount = await categoryTutors.count();

  await page.getByRole("link", { name: "تصفية" }).click();
  await expect(page).toHaveURL(/door=languages/);
  await waitForDeliveryPickerReady(page);
  await expect(page.getByTestId("search-door-languages")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: new RegExp(langTutor) })).toHaveCount(categoryCount, {
    timeout: 30_000,
  });
  await snap(page, "s2-search-online-390");

  await page
    .getByTestId("category-delivery-mode")
    .getByRole("button", { name: "في المنزل" })
    .click();
  await page.getByTestId("search-door-music").click();
  await expect(page).not.toHaveURL(/serviceId=/);
  await expect(page.getByRole("link", { name: new RegExp(langTutor) })).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(pianoTutor) }).first()).toBeVisible({
    timeout: 30_000,
  });

  await page.getByRole("button", { name: "جليسات أطفال" }).click();
  await expect(page.getByTestId("category-delivery-mode")).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(sitter) }).first()).toBeVisible({
    timeout: 30_000,
  });

  await page.getByRole("button", { name: "المدرسون" }).click();
  await page.getByRole("button", { name: "تحفيظ قرآن وتجويد" }).click();
  await expect(page.getByTestId("search-door-quran")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: new RegExp(quranTutor) }).first()).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/category/quran?mode=online");
  await expect(
    page.getByTestId("category-delivery-mode").getByRole("button", { name: "أونلاين" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "تصفية" }).click();
  await expect(page).toHaveURL(/\/search/);
  await expect(
    page.getByTestId("category-delivery-mode").getByRole("button", { name: "أونلاين" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "جليسات أطفال" }).click();
  await expect(page.getByTestId("category-delivery-mode")).toHaveCount(0);
  await expect(page).not.toHaveURL(/mode=online/);
  await page.getByRole("button", { name: "عرض الكل" }).click();
  await expect(page).not.toHaveURL(/mode=online/);

  await context.close();
});

test("s5. slow online switch keeps ?mode=online until capabilities resolve", async ({
  browser,
}) => {
  const { context, page } = await openAs(browser, "customer");
  await delayCapabilitiesResponse(page);
  await page.goto("/category/quran?mode=online");
  await expect(page.getByTestId("category-delivery-mode-pending")).toBeVisible();
  await expect(page).toHaveURL(/mode=online/);
  await expect(
    page.getByTestId("category-delivery-mode").getByRole("button", { name: "أونلاين" }),
  ).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });
  await context.close();
});

test("s6. home service doors stay visible while capabilities load", async ({ browser }) => {
  const { context, page } = await openAs(browser, "customer");
  await delayCapabilitiesResponse(page);
  await page.goto("/home");
  await expect(page.getByTestId("home-door-languages")).toBeVisible();
  await expect(page.getByTestId("home-online-lessons-pending")).toBeVisible();
  await expect(page.getByTestId("home-online-lessons")).toHaveCount(0);
  await expect(page.getByTestId("home-online-lessons")).toBeVisible({ timeout: 20_000 });
  await context.close();
});

test("s4. with online sessions switch off, home and category hide online entry and delivery choice", async ({
  browser,
}) => {
  const { context, page } = await openAs(browser, "customer");
  await page.goto("/home");
  await expect(page.getByTestId("home-online-lessons")).toHaveCount(0);
  await page.goto("/category/languages");
  await expect(page.getByTestId("category-delivery-mode")).toHaveCount(0);
  await context.close();
});

test("s3. in-home empty state offers online when available", async ({ browser }) => {
  const { context, page } = await openAs(browser, "customer");
  await page.goto("/category/languages");
  await waitForCategoryProviderListReady(page);
  await page
    .getByTestId("category-delivery-mode")
    .getByRole("button", { name: "في المنزل" })
    .click();
  await expect(page.getByText("جرب الحصص الأونلاين").first()).toBeVisible({ timeout: 30_000 });
  await waitForUiAnimationsToFinish(page);
  await snap(page, "s3-category-inperson-empty-390");
  await context.close();
});
