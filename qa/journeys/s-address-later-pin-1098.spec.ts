/**
 * #1098: new customer can skip home address, browse online lessons, then must fix the
 * address before in-home search works.
 */
import { test, expect, db, openAs, seed, signUpCustomerViaPhone, snap390 } from "./fixtures";
import { LOCAL_CI_EMULATOR_AREA, LOCAL_CI_EMULATOR_USERS } from "../local-ci/fixtures.mjs";
import type { Page } from "@playwright/test";
import { pickFreeLessonTime } from "./payments-helpers";

const TUTOR_NAME = LOCAL_CI_EMULATOR_USERS.quranTutor.fullName;
const MISMATCH_TITLE = "الموقع على الخريطة لا يطابق منطقة العنوان";
const CAIRO_PIN = { lat: 30.0444, lng: 31.2357 };
const DOB_LEAD = "نحتاج تاريخ ميلادك لنتأكد أن عمرك 18 سنة أو أكثر";

/** A birth date that clears the 18+ account rule (same idea as OnlineWebCustomerDobGate tests). */
function adultBirthDate(): string {
  const today = new Date();
  const y = today.getFullYear() - 25;
  const m = String(today.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}-15`;
}

async function completeSelfBookingDobGate(page: Page) {
  await expect(page.getByText(DOB_LEAD)).toBeVisible();
  await page.getByLabel("تاريخ الميلاد").fill(adultBirthDate());
  await page.getByRole("button", { name: "متابعة" }).click();
  await expect(page.getByText(DOB_LEAD)).toHaveCount(0, { timeout: 30_000 });
}

async function pickQuranOnlineCapability(page: Page) {
  await expect(page.getByRole("button", { name: "المادة" })).toBeVisible();
  await page.getByRole("button", { name: "المادة" }).click();
  await page.getByRole("option", { name: "حفظ" }).click();
  await expect(page.getByRole("button", { name: "المستوى" })).toBeVisible();
  await page.getByRole("button", { name: "المستوى" }).click();
  await page.getByRole("option", { name: "مبتدئ" }).click();
  const duration = page.getByRole("button", { name: /60 دقيقة/ });
  await expect(duration).toBeVisible({ timeout: 30_000 });
  await duration.click();
}

test.describe.serial("address later and pin mismatch (#1098)", () => {
  test.setTimeout(300_000);

  test("لاحقا then online Quran request without a home address", async ({ browser }) => {
    const { context, page } = await signUpCustomerViaPhone(browser);
    await page.goto("/setup");
    await page.getByPlaceholder(/اسمك الكامل|full name/i).fill("عميل لاحقا");
    await snap390(page, "1098-setup-later");
    await page.getByRole("button", { name: "لاحقا" }).click();
    await expect(page).toHaveURL(/\/home/, { timeout: 60_000 });

    await page.goto("/category/quran?mode=online");
    await expect(page.getByTestId("category-delivery-mode-pending")).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(
      page.getByTestId("category-delivery-mode").getByRole("button", { name: "أونلاين" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/متاح 1 مقدم خدمة/)).toBeVisible({ timeout: 60_000 });
    const tutorCard = page.getByRole("link", { name: new RegExp(TUTOR_NAME) }).first();
    await expect(tutorCard).toBeVisible();
    await tutorCard.click();
    await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}(\/)?$/);

    await page.getByRole("link", { name: /^احجز مع / }).first().click();
    await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}\/request/);
    await expect(page.getByText("أضف عنوان")).toHaveCount(0);
    const forWhom = page.getByRole("group", { name: "لمن الحجز؟" });
    await expect(forWhom.getByRole("button", { name: "أنا" })).toBeVisible();
    await forWhom.getByRole("button", { name: "أنا" }).click();
    await expect(forWhom.getByRole("button", { name: "أنا" })).toHaveAttribute("aria-pressed", "true");
    await completeSelfBookingDobGate(page);
    await pickQuranOnlineCapability(page);
    await pickFreeLessonTime(page);
    await expect(page.getByRole("button", { name: "اطلب حصة" })).toBeVisible();
    await page.getByRole("button", { name: "اطلب حصة" }).click();
    await expect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/, { timeout: 60_000 });
    const bookingId = page.url().match(/lessons\/([0-9a-f-]{36})/)![1];
    await expect(page.getByText(/ج\.م/).first()).toBeVisible({ timeout: 30_000 });

    const { data: booking, error: bookingErr } = await db
      .from("bookings")
      .select("id, service_mode, address_id, status")
      .eq("id", bookingId)
      .single();
    expect(bookingErr).toBeNull();
    expect(booking).toMatchObject({ service_mode: "online", address_id: null, status: "pending" });

    const { data: location, error: locErr } = await db
      .from("booking_locations")
      .select("address_id")
      .eq("booking_id", bookingId)
      .maybeSingle();
    expect(locErr).toBeNull();
    expect(location?.address_id ?? null).toBeNull();

    await context.close();
  });

  test("search shows pin mismatch, then results after the customer fixes the address", async ({
    browser,
  }) => {
    const { data: address, error: addressErr } = await db
      .from("addresses")
      .select("id")
      .eq("user_id", seed.users.customer)
      .eq("is_default", true)
      .single();
    if (addressErr || !address) throw addressErr ?? new Error("missing default address");

    const wrong = await db
      .from("addresses")
      .update({
        area: LOCAL_CI_EMULATOR_AREA.nameEn,
        lat: CAIRO_PIN.lat,
        lng: CAIRO_PIN.lng,
      })
      .eq("id", address.id);
    if (wrong.error) throw wrong.error;

    const { context, page } = await openAs(browser, "customer");
    await page.goto("/search");
    await expect(page.getByText(MISMATCH_TITLE)).toBeVisible({ timeout: 30_000 });
    await snap390(page, "1098-search-pin-mismatch");
    await page.getByRole("link", { name: "صحح العنوان" }).click();
    await expect(page).toHaveURL(new RegExp(`/addresses/${address.id}`));
    await snap390(page, "1098-address-form-mismatch");

    await page.getByRole("button", { name: /الشيخ زايد/ }).click();
    const fixed = await db
      .from("addresses")
      .update({
        lat: LOCAL_CI_EMULATOR_AREA.lat,
        lng: LOCAL_CI_EMULATOR_AREA.lng,
        area: LOCAL_CI_EMULATOR_AREA.nameEn,
      })
      .eq("id", address.id);
    if (fixed.error) throw fixed.error;
    await page.getByRole("button", { name: "حفظ" }).click();
    await expect(page).toHaveURL(/\/addresses/, { timeout: 30_000 });

    await page.goto("/search");
    await expect(page.getByText(MISMATCH_TITLE)).toHaveCount(0);
    await expect(page.getByText("لا يوجد أحد متاح الآن")).toHaveCount(0);
    await expect(page.getByText(/متاح .* مقدم خدمة/)).toBeVisible({ timeout: 60_000 });
    await context.close();
  });
});