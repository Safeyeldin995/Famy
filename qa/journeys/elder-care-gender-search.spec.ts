/**
 * Issue 1071: gender filter on search; no gender question at booking.
 * Needs emulator-seed for the licensed female nurse fixture.
 */
import type { Page } from "@playwright/test";
import {
  test,
  expect,
  db,
  seed,
  loadedBookingDays,
  newProviderAccount,
  providerIdFor,
  serviceBySlug,
  customerZoneNameAr,
  uploadDocument,
  JPEG,
} from "./fixtures";
import { openAsCustomer } from "./payments-helpers";
import { approveWithWorkingHours, newInHomeCustomer } from "./inhome-helpers";

const VISIT = "elderly-companionship";
const FEMALE_NURSE = "سناء الممرضة";
const ELDER = "والد التجربة";

const emulator = (seed as { emulator?: { providers: { nurse: string } } }).emulator;

async function linkElderVisitToZones() {
  const visit = await serviceBySlug(VISIT);
  const { data: zones } = await db.from("zones").select("id").eq("is_active", true);
  const link = await db.from("zone_services").upsert(
    (zones ?? []).map((z) => ({ zone_id: z.id, service_id: visit.id })),
    { onConflict: "zone_id,service_id", ignoreDuplicates: true },
  );
  if (link.error) throw link.error;
}

async function onboardMaleNurse() {
  const visit = await serviceBySlug(VISIT);
  const account = await newProviderAccount("male-nurse");
  const c = account.client;
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    const { error } = await c.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
  };
  const section = (p_section: string, p_payload: Record<string, unknown>) =>
    rpc("provider_save_onboarding_section", { p_section, p_payload });
  await rpc("provider_start_onboarding");
  const providerId = await providerIdFor(account.userId);
  await section("personal", {
    legal_name: account.fullName,
    date_of_birth: "1988-03-01",
    gender: "male",
  });
  await rpc("set_my_governorate", { p_governorate: "cairo" });
  await rpc("provider_update_offering_mode", { p_offering_mode: "in_person" });
  const { data: zone, error: zoneError } = await db
    .from("zones")
    .select("id")
    .eq("name_ar", (await customerZoneNameAr())!)
    .single();
  if (zoneError) throw zoneError;
  await section("coverage", { zone_ids: [zone.id] });
  await rpc("provider_set_elder_care_terms", { p_care_type: "nurse", p_skills: ["injections"] });
  await section("services", { service_ids: [visit.id] });
  await c.from("provider_services").update({ price_override: 280 }).eq("provider_id", providerId);
  for (const type of [
    "id_card_front",
    "id_card_back",
    "profile_photo",
    "nursing_syndicate_card",
    "nursing_qualification",
  ]) {
    await uploadDocument(c, type);
  }
  const avatar = `${account.userId}/avatar.jpg`;
  const photo = await c.storage.from("avatars").upload(avatar, JPEG, { contentType: "image/jpeg" });
  if (photo.error) throw photo.error;
  await db.from("profiles").update({ avatar_url: avatar }).eq("id", account.userId);
  await section("review", { confirmed: true });
  await rpc("provider_submit_onboarding");
  return { account, providerId };
}

/** Service → time → «العنوان والمستفيد» on /book/<providerId>. */
async function openRecipientStep(page: Page, providerId: string) {
  await page.goto(`/book/${providerId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  const days = await loadedBookingDays(page);
  let open = 2;
  while (await days.nth(open).isDisabled()) open += 1;
  await days.nth(open).click();
  await expect(days.nth(open)).toHaveAttribute("aria-pressed", "true");
  await page.locator(".booking-times button:enabled").first().click();
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
  await expect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
}

const chip = (page: Page, name: string) => page.locator("#elder-care-details").getByRole("button", { name, exact: true });

async function finishBooking(page: Page) {
  await expect(page.locator("#elder-care-details").getByText(/جنس مقدم الرعاية/)).toHaveCount(0);
  await chip(page, "يوجد أحد من العائلة").click();
  await page.getByRole("button", { name: "راجع وأكد" }).click();
  await expect(page.getByRole("heading", { name: "راجع وأكد", level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /الدفع نقدا عند الزيارة/ }).click();
  await page.getByRole("button", { name: /^(تأكيد الحجز|ادفع)/ }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
}

test("r3. search filters by gender; male nurse books without a gender question", async ({ browser }) => {
  test.skip(!emulator?.providers?.nurse, "run node qa/local-ci/emulator-seed.mjs first");
  test.setTimeout(360_000);
  await linkElderVisitToZones();
  const { account: maleAccount, providerId: maleProviderId } = await onboardMaleNurse();
  await approveWithWorkingHours(browser, maleAccount, maleProviderId);

  const customer = await newInHomeCustomer("rgender2");
  const elder = await db.from("family_members").insert({
    customer_id: customer.userId,
    full_name: ELDER,
    relationship: "father",
    date_of_birth: "1950-01-01",
    is_active: true,
  });
  if (elder.error) throw elder.error;

  const { page, context } = await openAsCustomer(browser, customer);
  await page.goto("/category/elderly-care");
  await expect(page.getByTestId("elder-caregiver-gender")).toBeVisible({ timeout: 30_000 });

  const genderGroup = page.getByTestId("elder-caregiver-gender");
  await genderGroup.getByRole("button", { name: "أنثى" }).click();
  await expect(page.getByText(FEMALE_NURSE)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(maleAccount.fullName)).toHaveCount(0);

  await genderGroup.getByRole("button", { name: "ذكر" }).click();
  await expect(page.getByText(maleAccount.fullName)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(FEMALE_NURSE)).toHaveCount(0);

  await openRecipientStep(page, maleProviderId);
  await page.getByRole("button", { name: new RegExp(ELDER) }).click();
  await chip(page, "لا").click();
  await chip(page, "قياس ضغط الدم").click();
  await finishBooking(page);

  const id = page.url().match(/booking\/([0-9a-f-]{36})/)![1];
  const { data: booking, error } = await db
    .from("bookings")
    .select("caregiver_gender_preference, elder_care_details")
    .eq("id", id)
    .single();
  if (error) throw error;
  expect(booking?.caregiver_gender_preference).toBe("any");
  expect(booking?.elder_care_details).toMatchObject({ tasks: ["bp"] });

  await context.close();
});