/**
 * #1098: new customer can skip home address, browse online lessons, then must fix the
 * address before in-home search works.
 */
import { test, expect, db, openAs, seed, signUpCustomerViaPhone, snap390 } from "./fixtures";
import { LOCAL_CI_EMULATOR_AREA, LOCAL_CI_EMULATOR_USERS } from "../local-ci/fixtures.mjs";
import { pickFreeLessonTime } from "./payments-helpers";

const TUTOR_NAME = LOCAL_CI_EMULATOR_USERS.quranTutor.fullName;
const MISMATCH_TITLE = "الموقع على الخريطة لا يطابق منطقة العنوان";
const CAIRO_PIN = { lat: 30.0444, lng: 31.2357 };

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
    await expect(page.getByText(/متاح 1 مقدم خدمة/)).toBeVisible({ timeout: 60_000 });
    const tutorCard = page.getByRole("link", { name: new RegExp(TUTOR_NAME) }).first();
    await expect(tutorCard).toBeVisible();
    await tutorCard.click();

    const providerId = page.url().match(/\/provider\/([0-9a-f-]{36})/i)?.[1];
    expect(providerId).toBeTruthy();
    await page.goto(`/online/tutors/${providerId}/request`);
    await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}\/request/);
    await expect(page.getByText("أضف عنوان")).toHaveCount(0);
    const forWhom = page.getByRole("group", { name: "لمن الحجز؟" });
    if (await forWhom.count()) {
      await forWhom.getByRole("button", { name: "أنا" }).click();
    }
    await page.getByRole("button", { name: /دقيقة/ }).first().click();
    await pickFreeLessonTime(page);
    await page.getByRole("button", { name: "اطلب حصة" }).click();
    await expect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/, { timeout: 60_000 });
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