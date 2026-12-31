/**
 * Shared fixture for the launch journeys (Phase 1 safety net).
 *
 * Journeys run on REAL routes of the production build against the local
 * Supabase stack from qa/local-ci (loopback-only guard in qa/local-ci/env.mjs).
 * Every journey asserts what the person sees on screen; database reads are
 * extra checks on top, never the only proof.
 *
 * Users: each test creates its own fresh provider account, so journeys never
 * share state. The admin reuses the aal2 session that global setup created by
 * passing the real TOTP screen (qa/local-ci/global-setup.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { expect as pwExpect } from "@playwright/test";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseAuthStorageKey, LOCAL_CI_APP_PORT } from "../local-ci/env.mjs";
import { LOCAL_CI_PASSWORD, generatedTestPhone, TEST_PHONE_PREFIX } from "../local-ci/fixtures.mjs";
import { stubExternalNetwork } from "../local-ci/stub-network";
import { test, expect, db, openAs, seed, authenticatedClient, setKnownOtp, waitForHydration } from "../local-ci/tests/fixtures";

export { test, expect, db, openAs, seed, authenticatedClient, waitForHydration };

const SUPABASE_URL = () => process.env.LOCAL_SUPABASE_URL!;
const PUBLISHABLE_KEY = () => process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!;

export const SCREENSHOT_DIR = path.resolve("qa/report/journeys-screens");

/** Full-page screenshot of a key screen; uploaded as a CI artifact. */
export async function snap(page: Page, name: string) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`), fullPage: true });
}

/** Arabic mobile-width captures for #1098 review evidence. */
export async function snap390(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await snap(page, name);
}

/**
 * The «متى؟» day strip once every shown day knows its free times (no day is aria-busy).
 * Before that a day off is not told apart from a day still loading.
 */
export async function loadedBookingDays(page: Page) {
  const days = page.locator("#booking-date button");
  await pwExpect(days.first()).toBeVisible({ timeout: 30_000 });
  await pwExpect(page.locator('#booking-date button[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  return days;
}

export type ProviderAccount = {
  email: string;
  userId: string;
  fullName: string;
  client: SupabaseClient;
  session: Session;
};

/** Test-only numbers, unique per run and never one of the seeded fixture numbers. */
function testPhone() {
  return generatedTestPhone(TEST_PHONE_PREFIX.journeyAccount);
}

/** A brand-new provider account (signup_role=provider), signed in with a password session. */
export async function newProviderAccount(label: string): Promise<ProviderAccount> {
  const email = `journey-${label}-${randomUUID()}@famy-local-ci.test`;
  const fullName = `مقدم ${label} تجربة`;
  const created = await db.auth.admin.createUser({
    email,
    email_confirm: true,
    password: LOCAL_CI_PASSWORD,
    user_metadata: { signup_role: "provider", full_name: fullName },
  });
  if (created.error || !created.data.user) throw created.error ?? new Error("createUser failed");
  const userId = created.data.user.id;
  const phone = await db.from("profiles").update({ phone: testPhone() }).eq("id", userId);
  if (phone.error) throw phone.error;

  const client = createClient(SUPABASE_URL(), PUBLISHABLE_KEY(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const signIn = await client.auth.signInWithPassword({ email, password: LOCAL_CI_PASSWORD });
  if (signIn.error || !signIn.data.session) throw signIn.error ?? new Error("sign-in failed");
  return { email, userId, fullName, client, session: signIn.data.session };
}

/** A browser page signed in as this provider, external hosts stubbed. */
export async function openAsProvider(browser: Browser, account: ProviderAccount) {
  const baseURL = `http://127.0.0.1:${LOCAL_CI_APP_PORT}`;
  const origin = new URL(baseURL).origin;
  const context = await browser.newContext({
    storageState: {
      cookies: [
        {
          name: "famio_lang",
          value: "ar",
          domain: "127.0.0.1",
          path: "/",
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [
        {
          origin,
          localStorage: [
            { name: "famio.lang", value: "ar" },
            { name: supabaseAuthStorageKey(SUPABASE_URL()), value: JSON.stringify(account.session) },
          ],
        },
      ],
    },
  });
  await stubExternalNetwork(context);
  const page = await context.newPage();
  return { context, page };
}

async function rpc(client: SupabaseClient, fn: string, args: Record<string, unknown> = {}) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

export async function serviceBySlug(slug: string) {
  const { data, error } = await db
    .from("services")
    .select("id, slug, name_ar, minimum_price, maximum_price")
    .eq("slug", slug)
    .single();
  if (error) throw error;
  return data as { id: string; slug: string; name_ar: string; minimum_price: number | null; maximum_price: number | null };
}

export async function localZoneId() {
  const { data, error } = await db.from("zones").select("id").eq("name_en", "Local CI Zone").single();
  if (error) throw error;
  return data.id as string;
}

async function teachingIds() {
  const [subject, curriculum, level] = await Promise.all([
    db.from("teaching_subjects").select("id").eq("code", "math").single(),
    db.from("teaching_curricula").select("id").eq("code", "eg_national_lang").single(),
    db.from("teaching_levels").select("id").eq("code", "g7").single(),
  ]);
  for (const r of [subject, curriculum, level]) if (r.error) throw r.error;
  return { subjectId: subject.data!.id, curriculumId: curriculum.data!.id, levelId: level.data!.id };
}

export async function providerIdFor(userId: string) {
  const { data, error } = await db.from("providers").select("id").eq("profile_id", userId).single();
  if (error) throw error;
  return data.id as string;
}

export async function uploadDocument(client: SupabaseClient, type: string) {
  const prepared = (await rpc(client, "provider_prepare_document_upload", {
    p_type: type,
    p_content_type: "image/jpeg",
    p_size_bytes: 512,
  })) as { path: string };
  await rpc(client, "provider_finalize_document_upload", { p_path: prepared.path, p_type: type });
}

export type Application = {
  providerId: string;
  /** Service names the provider applied for, as the admin and customer screens show them. */
  serviceNames: string[];
  serviceIds: string[];
  teachingGroups: number;
};

/**
 * Builds and submits an application through the same RPCs the apply wizard
 * calls (src/routes/pro.apply.tsx), for journeys whose subject is the admin
 * decision rather than the wizard itself. Journey (a) drives the wizard UI.
 *
 * Applies for one in-home service (hourly babysitting) and one teaching
 * service with one teaching group (school subjects, math, grade 7).
 */
export async function submitInHomeAndTeachingApplication(
  account: ProviderAccount,
  opts: { zoneId?: string } = {},
): Promise<Application> {
  const c = account.client;
  await rpc(c, "provider_start_onboarding");
  const providerId = await providerIdFor(account.userId);
  const babysitting = await serviceBySlug("hourly-babysitting");
  const tutoring = await serviceBySlug("school-subject-tutoring");
  const zoneId = opts.zoneId ?? (await localZoneId());

  await rpc(c, "provider_save_onboarding_section", {
    p_section: "personal",
    p_payload: { legal_name: account.fullName, date_of_birth: "1990-05-01" },
  });
  await rpc(c, "set_my_governorate", { p_governorate: "cairo" });
  await rpc(c, "provider_update_offering_mode", { p_offering_mode: "both" });
  await rpc(c, "provider_save_onboarding_section", {
    p_section: "coverage",
    p_payload: { zone_ids: [zoneId] },
  });
  await rpc(c, "provider_save_onboarding_section", {
    p_section: "services",
    p_payload: { service_ids: [babysitting.id, tutoring.id] },
  });
  // Babysitting is priced by the provider on Production (and in the local seed): the wizard's
  // price stepper writes provider_services.price_override, as here, inside the service range.
  const sitterPrice = await account.client
    .from("provider_services")
    .update({ price_override: 250 })
    .eq("provider_id", providerId)
    .eq("service_id", babysitting.id);
  if (sitterPrice.error) throw sitterPrice.error;
  // Its details (max children and an age group) are required before submit, as in the wizard.
  const { data: ageGroup, error: ageError } = await db
    .from("child_age_groups")
    .select("code")
    .eq("is_active", true)
    .order("sort_order")
    .limit(1)
    .single();
  if (ageError) throw ageError;
  await rpc(c, "provider_save_onboarding_section", {
    p_section: "experience",
    p_payload: { max_children_per_booking: 2, age_group_capabilities: [{ code: ageGroup.code }] },
  });
  const t = await teachingIds();
  await rpc(c, "provider_save_teaching_group", {
    p_service_id: tutoring.id,
    p_subject_id: t.subjectId,
    p_curriculum_id: t.curriculumId,
    p_level_ids: [t.levelId],
    p_session_duration_min: 60,
    p_session_price: 400,
  });

  for (const type of ["id_card_front", "id_card_back", "profile_photo"]) {
    await uploadDocument(c, type);
  }
  // The wizard uploads the photo to the avatars bucket, then stores its path as the profile
  // avatar (src/routes/pro.apply.tsx onPhoto). A path with no object behind it would make
  // every screen that lists this provider fail to sign the avatar (400 on storage sign).
  const avatarPath = `${account.userId}/avatar.jpg`;
  const uploaded = await c.storage
    .from("avatars")
    .upload(avatarPath, JPEG, { contentType: "image/jpeg", upsert: false });
  if (uploaded.error) throw uploaded.error;
  const avatar = await db
    .from("profiles")
    .update({ avatar_url: avatarPath })
    .eq("id", account.userId);
  if (avatar.error) throw avatar.error;
  await rpc(c, "provider_save_onboarding_section", { p_section: "review", p_payload: { confirmed: true } });

  const submittable = (await rpc(c, "provider_onboarding_submittable", { p_provider_id: providerId })) as {
    complete: boolean;
    missing?: unknown;
  };
  if (!submittable.complete) {
    throw new Error(`application not submittable: ${JSON.stringify(submittable)}`);
  }
  await rpc(c, "provider_submit_onboarding");
  return {
    providerId,
    serviceNames: [babysitting.name_ar, tutoring.name_ar],
    serviceIds: [babysitting.id, tutoring.id],
    teachingGroups: 1,
  };
}

/** The provider_services and teaching-group rows the server holds for this provider. */
export async function providerItems(providerId: string) {
  const [services, groups] = await Promise.all([
    db.from("provider_services").select("service_id, status").eq("provider_id", providerId),
    db.from("provider_teaching_capabilities").select("service_id, status").eq("provider_id", providerId),
  ]);
  if (services.error) throw services.error;
  if (groups.error) throw groups.error;
  return { services: services.data ?? [], groups: groups.data ?? [] };
}

// Smallest valid JPEG (1x1), so the upload path runs on a real image.
export const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);
export const jpegFile = (name: string) => ({ name, mimeType: "image/jpeg", buffer: JPEG });

/**
 * Drives the real apply wizard at /pro/apply as an in-home (hourly babysitting)
 * applicant: personal details and photo, zone and service, ID front and back,
 * agreement, submit. Screenshots of each step go to the CI artifact.
 */
export async function applyViaWizard(page: Page, fullName: string, shot = "a", zoneName?: string) {
  await page.goto("/pro/apply");
  await pwExpect(page.getByText("الخطوة 1 من 3")).toBeVisible({ timeout: 30_000 });

  // Step 1: personal details and photo.
  await page.getByLabel("الاسم كما في البطاقة").fill(fullName);
  await page.locator("#apply-birth-date").fill("1990-05-01");
  await page.getByRole("button", { name: "المحافظة" }).click();
  await page.getByRole("option", { name: "القاهرة" }).or(page.getByRole("button", { name: "القاهرة" })).first().click();
  await page.locator("#apply-photo input[type=file]").setInputFiles(jpegFile("photo.jpg"));
  await snap(page, `${shot}-step1-personal`);
  await page.getByRole("button", { name: "التالي" }).click();

  // Step 2: in-home work (babysitting), zone and service.
  await pwExpect(page.getByText("الخطوة 2 من 3")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("radio", { name: /جليسة أطفال/ }).first().click();
  // One work area: the named one (journey b uses the customer's area), else the first offered.
  const zoneChips = page.locator("#apply-zones").getByRole("button");
  await (zoneName ? zoneChips.filter({ hasText: zoneName }) : zoneChips).first().click();
  const services = page.locator("#apply-services");
  await pwExpect(services).toBeVisible();
  const hourly = services.getByRole("checkbox", { name: /جليسة أطفال بالساعة/ });
  if ((await hourly.getAttribute("aria-checked")) !== "true") await hourly.click();
  // Babysitting details the server needs before submit and approval: max children and ages.
  const babysitting = page.locator("#apply-babysitting");
  await pwExpect(babysitting.getByText("أقصى عدد من الأطفال في الحجز الواحد")).toBeVisible();
  await babysitting.getByRole("group").getByRole("button").first().click();
  await snap(page, `${shot}-step2-services`);
  await page.getByRole("button", { name: "التالي" }).click();

  // Step 3: ID documents and agreement, then submit.
  await pwExpect(page.getByText("الخطوة 3 من 3")).toBeVisible({ timeout: 30_000 });
  await page.locator("#apply-id-front input[type=file]").setInputFiles(jpegFile("front.jpg"));
  await page.locator("#apply-id-back input[type=file]").setInputFiles(jpegFile("back.jpg"));
  await page.getByText("تأكيد صحة البيانات").or(page.locator("label:has(input[type=checkbox])").last()).first().click();
  await snap(page, `${shot}-step3-documents`);
  await page.getByRole("button", { name: "أرسل الطلب" }).click();
  await pwExpect(page.getByText(/نراجع طلبك|قيد المراجعة/).first()).toBeVisible({ timeout: 30_000 });
}

/**
 * Real phone sign-up for a provider: /login?as=provider, phone, OTP, password.
 * The local stack sends OTPs through the app's mock SMS provider, which never
 * returns the code, so setKnownOtp stores a known code for the latest SIGNUP
 * row, the way a person types the SMS they received (qa/local-ci/tests/fixtures.ts).
 */
export async function signUpProviderViaPhone(browser: Browser) {
  return signUpViaPhone(browser, "/login?as=provider");
}

/** Real phone sign-up for a customer: /login, phone, OTP, gender and password (see above). */
export async function signUpCustomerViaPhone(browser: Browser) {
  return signUpViaPhone(browser, "/login");
}

async function signUpViaPhone(browser: Browser, loginPath: string) {
  const context = await browser.newContext({
    storageState: path.resolve("qa/.auth/local-ci/anon.json"),
  });
  await stubExternalNetwork(context);
  const page = await context.newPage();
  const local = testPhone();
  await page.goto(loginPath);
  // The page hydrates after first paint; type once the form is interactive.
  await waitForHydration(page);
  const phoneInput = page.getByLabel("رقم الهاتف");
  await phoneInput.click();
  await phoneInput.pressSequentially(local.slice(1));
  const cont = page.getByRole("button", { name: "متابعة", exact: true });
  await pwExpect(cont).toBeEnabled({ timeout: 15_000 });
  await cont.click();
  await pwExpect(page).toHaveURL(/\/otp/, { timeout: 30_000 });
  const code = await setKnownOtp(`+2${local}`, "246810", "SIGNUP");
  await page.getByTestId("otp-input").fill(code);
  await pwExpect(page.getByLabel("تأكيد كلمة المرور")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("radio", { name: "أنثى" }).click();
  const passwords = page.locator("input[type=password]");
  await passwords.nth(0).fill(LOCAL_CI_PASSWORD);
  await passwords.nth(1).fill(LOCAL_CI_PASSWORD);
  await page.getByRole("button", { name: "حفظ" }).click();
  await pwExpect(page).not.toHaveURL(/set-password/, { timeout: 30_000 });
  const { data, error } = await db
    .from("profiles")
    .select("id")
    .in("phone", [`2${local}`, `+2${local}`, local])
    .single();
  if (error) throw error;
  return { context, page, userId: data.id as string, phone: local };
}

/**
 * Arabic name of the zone that covers the seeded customer's default address. The emulator
 * fixtures (run before the journeys in CI) move that address to another area.
 */
export async function customerZoneNameAr() {
  const { data: customer } = await db.auth.admin.listUsers({ perPage: 200 });
  const id = customer.users.find((u) => u.email === "parent@famy-local-ci.test")?.id;
  const { data: addresses } = await db.from("addresses").select("*").eq("is_default", true);
  const address = (addresses ?? []).find((a: Record<string, unknown>) =>
    Object.values(a).includes(id),
  ) as { area?: string | null } | undefined;
  const { data: zones } = await db.from("zones").select("name_en, name_ar").eq("is_active", true);
  const match = (zones ?? []).find((z) => z.name_en === address?.area);
  return (match ?? (zones ?? []).find((z) => z.name_en === "Local CI Zone"))?.name_ar;
}

/**
 * Accept every submitted item still waiting on the provider review page, one by one.
 * Teaching groups and certificates come from their own queries and are listed after the
 * documents and services, so count only once the page says every item is loaded. Each click
 * is confirmed by one more accepted item, which an item listed late cannot change.
 */
export async function acceptAllItems(page: Page) {
  const accept = (pressed: boolean) =>
    page.getByTestId("review-item").getByRole("button", { name: "قبول", exact: true, pressed });
  await pwExpect(
    page.locator('[data-testid="provider-review-items"][aria-busy="false"]'),
    "every review item is loaded",
  ).toBeVisible({ timeout: 30_000 });
  await pwExpect(page.getByTestId("review-item").first()).toBeVisible({ timeout: 30_000 });
  const open = accept(false);
  while ((await open.count()) > 0) {
    const accepted = await accept(true).count();
    await open.first().click();
    await pwExpect(accept(true), "the clicked item is accepted").toHaveCount(accepted + 1, { timeout: 30_000 });
  }
}

/** «اعتماد الطلب» after accepting each item: opens only when every required item is accepted. */
export async function acceptAndApprove(page: Page) {
  const approve = page.getByRole("button", { name: "اعتماد الطلب" });
  await pwExpect(approve).toBeVisible({ timeout: 30_000 });
  await acceptAllItems(page);
  await pwExpect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await page.getByRole("dialog").getByRole("button", { name: "اعتماد الطلب" }).click();
}
