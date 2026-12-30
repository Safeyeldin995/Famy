/**
 * Journey r (safety): a companion never gives injections and never appears under the home
 * nursing visit «زيارة تمريض منزلية».
 *
 * r1: a companion applies through the real wizard. The visit disappears once «مرافق» is chosen,
 *     daily care stays; the admin approves.
 *     A customer sees the companion under daily care and not under the nursing visit, then books
 *     daily care with blood pressure on /book: injections and wound dressing are not offered and
 *     the customer's children are not listed as the person receiving care.
 * r2: a verified nurse on the visit: choosing injections answers «نعم» and locks «لا»; the
 *     booking is stored with needs_nursing = true.
 *
 * Setup without a product UI: the zone link of the elder services (an admin catalog setting,
 * journey b), an elder family member, and in r2 the nurse's application RPCs.
 */
import type { Browser, Page } from "@playwright/test";
import {
  test,
  expect,
  db,
  snap,
  jpegFile,
  loadedBookingDays,
  newProviderAccount,
  openAsProvider,
  providerIdFor,
  serviceBySlug,
  customerZoneNameAr,
  uploadDocument,
  JPEG,
  type ProviderAccount,
} from "./fixtures";
import { openAsCustomer } from "./payments-helpers";
import {
  adminApproves,
  approveWithWorkingHours,
  newInHomeCustomer,
  type InHomeCustomer,
} from "./inhome-helpers";

const VISIT = "elderly-companionship";
const DAILY = "elderly-daily-assistance";
const ELDER = "نادية التجربة";

async function linkElderServicesToZones() {
  const { data: zones } = await db.from("zones").select("id").eq("is_active", true);
  const services = await Promise.all([VISIT, DAILY].map(serviceBySlug));
  const link = await db.from("zone_services").upsert(
    (zones ?? []).flatMap((z) => services.map((s) => ({ zone_id: z.id, service_id: s.id }))),
    { onConflict: "zone_id,service_id", ignoreDuplicates: true },
  );
  if (link.error) throw link.error;
}

async function customerWithElder(label: string): Promise<InHomeCustomer> {
  const customer = await newInHomeCustomer(label);
  const elder = await db.from("family_members").insert({
    customer_id: customer.userId,
    full_name: ELDER,
    relationship: "mother",
    date_of_birth: "1950-01-01",
    is_active: true,
  });
  if (elder.error) throw elder.error;
  return customer;
}

/** Drives /pro/apply as a companion: the visit is hidden, daily care is chosen. */
async function applyAsCompanion(browser: Browser, account: ProviderAccount) {
  const visit = await serviceBySlug(VISIT);
  const daily = await serviceBySlug(DAILY);
  const { page, context } = await openAsProvider(browser, account);
  await page.goto("/pro/apply");
  await expect(page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("الاسم كما في البطاقة").fill(account.fullName);
  await page.locator("#apply-birth-date").fill("1990-05-01");
  await page.getByRole("button", { name: "المحافظة" }).click();
  await page
    .getByRole("option", { name: "القاهرة" })
    .or(page.getByRole("button", { name: "القاهرة" }))
    .first()
    .click();
  await page.locator("#apply-photo input[type=file]").setInputFiles(jpegFile("photo.jpg"));
  await page.getByRole("button", { name: "التالي" }).click();

  await expect(page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("radio", { name: /كبار السن/ })
    .first()
    .click();
  const zoneNameAr = await customerZoneNameAr();
  await page
    .locator("#apply-zones")
    .getByRole("button")
    .filter({ hasText: zoneNameAr! })
    .first()
    .click();
  const services = page.locator("#apply-services");
  const service = (name: string) => services.getByRole("checkbox", { name });
  await expect(service(visit.name_ar)).toBeVisible();
  await service(visit.name_ar).click();
  await services.getByRole("radio", { name: /مرافق \/ مرافقة/ }).click();
  await expect(service(visit.name_ar), "a companion is not offered the nursing visit").toHaveCount(
    0,
  );
  await expect(page.getByTestId("apply-companion-no-visit")).toBeVisible();
  await service(daily.name_ar).click();
  await page.locator("#apply-gender").getByRole("button", { name: "أنثى" }).click();
  await snap(page, "r1-companion-step2");
  await page.getByRole("button", { name: "التالي" }).click();

  await expect(page.getByText("الخطوة 3 من 3")).toBeVisible({ timeout: 30_000 });
  await page.locator("#apply-id-front input[type=file]").setInputFiles(jpegFile("front.jpg"));
  await page.locator("#apply-id-back input[type=file]").setInputFiles(jpegFile("back.jpg"));
  await page
    .getByText("تأكيد صحة البيانات")
    .or(page.locator("label:has(input[type=checkbox])").last())
    .first()
    .click();
  await page.getByRole("button", { name: "أرسل الطلب" }).click();
  await expect(page.getByText(/نراجع طلبك|قيد المراجعة/).first()).toBeVisible({ timeout: 30_000 });
  await context.close();

  const providerId = await providerIdFor(account.userId);
  const { data: rows } = await db
    .from("provider_services")
    .select("service_id")
    .eq("provider_id", providerId);
  expect(rows?.map((r) => r.service_id)).toEqual([daily.id]);
  return providerId;
}

/** Service → time → «العنوان والمستفيد» on /book/<providerId>. */
async function openRecipientStep(page: Page, providerId: string) {
  await page.goto(`/book/${providerId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "اختر الموعد" }).click();
  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  // The default working week has days off: take the first offered day with a free time.
  const days = await loadedBookingDays(page);
  let open = 2;
  while (await days.nth(open).isDisabled()) open += 1;
  await days.nth(open).click();
  await expect(days.nth(open)).toHaveAttribute("aria-pressed", "true");
  await page.locator(".booking-times button:enabled").first().click();
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();
  await expect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
}

const chip = (page: Page, name: string) =>
  page.locator("#elder-care-details").getByRole("button", { name, exact: true });

async function finishBooking(page: Page) {
  await expect(page.locator("#elder-care-details").getByText(/جنس مقدم الرعاية/)).toHaveCount(0);
  await chip(page, "يوجد أحد من العائلة").click();
  await page.getByRole("button", { name: "راجع وأكد" }).click();
  await expect(page.getByRole("heading", { name: "راجع وأكد", level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /الدفع نقدا عند الزيارة/ }).click();
  await page.getByRole("button", { name: /^(تأكيد الحجز|ادفع)/ }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const id = page.url().match(/booking\/([0-9a-f-]{36})/)![1];
  const { data, error } = await db
    .from("bookings")
    .select("needs_nursing, elder_care_details, service:services(slug)")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as unknown as {
    needs_nursing: boolean;
    elder_care_details: { tasks: string[]; needs_nursing: boolean };
    service: { slug: string };
  };
}

test("r1. a companion is booked for daily care with blood pressure, never for injections or the nursing visit", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  await linkElderServicesToZones();
  const visit = await serviceBySlug(VISIT);
  const daily = await serviceBySlug(DAILY);
  const account = await newProviderAccount("companion");
  const providerId = await applyAsCompanion(browser, account);
  // The wizard already gave this applicant default working hours.
  await adminApproves(browser, account, providerId);

  const customer = await customerWithElder("rcomp");
  const { page, context } = await openAsCustomer(browser, customer);
  await page.goto("/category/elderly-care");
  const card = page.getByText(account.fullName).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  const pickService = async (name: string) => {
    await page.locator(".customer-filter-picker").first().getByRole("button").first().click();
    await page
      .getByRole("option", { name })
      .or(page.getByRole("dialog").getByRole("button", { name }))
      .first()
      .click();
  };
  const searched = (serviceId: string) =>
    page.waitForResponse(
      (r) =>
        r.url().includes("search_marketplace_providers") &&
        (r.request().postData() ?? "").includes(serviceId),
    );
  const visitSearch = searched(visit.id);
  await pickService(visit.name_ar);
  const listed = (await (await visitSearch).json()) as { id: string }[];
  expect(
    listed.map((p) => p.id),
    "not listed under the nursing visit",
  ).not.toContain(providerId);
  await expect(page.getByText(account.fullName)).toHaveCount(0);
  await snap(page, "r1-nursing-visit-list");
  await pickService(daily.name_ar);
  await expect(card).toBeVisible({ timeout: 30_000 });

  await openRecipientStep(page, providerId);
  await expect(page.getByRole("button", { name: new RegExp(ELDER) })).toBeVisible();
  await expect(
    page.getByRole("button", { name: new RegExp(customer.kidName) }),
    "children are not listed",
  ).toHaveCount(0);
  await expect(page.getByText(/215/)).toHaveCount(0);
  await page.getByRole("button", { name: new RegExp(ELDER) }).click();
  for (const name of ["قياس ضغط الدم", "قياس السكر", "إعطاء الأدوية", "تذكير بالأدوية"]) {
    await expect(chip(page, name)).toBeVisible();
  }
  for (const name of ["حقن", "تضميد الجروح"]) await expect(chip(page, name)).toHaveCount(0);
  await chip(page, "لا").click();
  await chip(page, "قياس ضغط الدم").click();
  await snap(page, "r1-daily-care-details");
  const booking = await finishBooking(page);
  expect(booking).toMatchObject({
    needs_nursing: false,
    elder_care_details: { tasks: ["bp"], needs_nursing: false },
    service: { slug: DAILY },
  });

  // The Product Owner's repro, sent straight to the server.
  const forced = await customer.client.rpc("create_booking", {
    p_provider_id: providerId,
    p_service_id: visit.id,
    p_address_id: (await db.from("addresses").select("id").eq("user_id", customer.userId).single())
      .data!.id,
    p_start_at: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    p_end_at: new Date(Date.now() + 6 * 86_400_000 + 2 * 3_600_000).toISOString(),
    p_idempotency_key: crypto.randomUUID(),
    p_family_member_id: (
      await db
        .from("family_members")
        .select("id")
        .eq("customer_id", customer.userId)
        .eq("full_name", ELDER)
        .single()
    ).data!.id,
    p_elder_care_details: {
      needs_nursing: false,
      tasks: ["injections", "wound_dressing"],
      home_presence: "alone",
      caregiver_gender_preference: "any",
    },
  });
  expect(forced.error?.message).toMatch(/BOOKING_(PROVIDER_INELIGIBLE|NURSE_REQUIRED)/);
  await context.close();
});

test("r2. a nurse visit with injections answers yes, locks no and is stored as nursing", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  await linkElderServicesToZones();
  const visit = await serviceBySlug(VISIT);
  const account = await newProviderAccount("nurse");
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
    date_of_birth: "1990-05-01",
    gender: "female",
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
  const price = await c
    .from("provider_services")
    .update({ price_override: 300 })
    .eq("provider_id", providerId);
  if (price.error) throw price.error;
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
  const profile = await db.from("profiles").update({ avatar_url: avatar }).eq("id", account.userId);
  if (profile.error) throw profile.error;
  await section("review", { confirmed: true });
  await rpc("provider_submit_onboarding");
  await approveWithWorkingHours(browser, account, providerId);

  const customer = await customerWithElder("rnurse");
  const { page, context } = await openAsCustomer(browser, customer);
  await openRecipientStep(page, providerId);
  await page.getByRole("button", { name: new RegExp(ELDER) }).click();
  await chip(page, "لا").click();
  await expect(chip(page, "لا")).toHaveAttribute("aria-pressed", "true");
  await chip(page, "حقن").click();
  await expect(chip(page, "نعم")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "لا")).toBeDisabled();
  await expect(page.getByTestId("elder-care-nursing-locked")).toBeVisible();
  await snap(page, "r2-nurse-injections");
  const booking = await finishBooking(page);
  expect(booking).toMatchObject({
    needs_nursing: true,
    elder_care_details: { tasks: ["injections"], needs_nursing: true },
    service: { slug: VISIT },
  });
  await context.close();
});
