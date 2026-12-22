/**
 * Helpers for journeys (e) payments and (g) cancellations.
 *
 * Setup without a product UI (documented per spec header):
 *  - newCustomerAccount: a fresh customer with one child, so wallet balances never
 *    leak between tests (sign-up itself is journey d1).
 *  - creditWallet: the admin wallet adjust RPC with the admin's aal2 session (the
 *    admin screen for it is journey h).
 *  - simulatePaymobCardCapture: Paymob is external and edge-runtime is not part of the
 *    local stack. This runs, with the service role, the exact RPCs the server calls:
 *    paymob_reserve_checkout and paymob_store_checkout_intention (what
 *    src/lib/paymob/paymobCheckout.server.ts stores once Paymob answers), then
 *    paymob_apply_transaction_webhook with the arguments
 *    supabase/functions/paymob-webhook/index.ts builds from a signed success callback.
 *    Nothing marks the payment paid except that webhook RPC.
 *  - shiftLessonStart: time passing (to put a lesson inside the late-cancel window).
 */
import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { expect as pwExpect } from "@playwright/test";
import {
  LOCAL_CI_PASSWORD, LOCAL_CI_USERS, LOCAL_CI_CHILD, generatedTestPhone, TEST_PHONE_PREFIX,
} from "../local-ci/fixtures.mjs";
import { db, authenticatedClient, openAsProvider, snap, type ProviderAccount } from "./fixtures";

let n = 0;
function testPhone() {
  n += 1;
  return generatedTestPhone(TEST_PHONE_PREFIX.journeyCustomer, n);
}

export type CustomerAccount = ProviderAccount & { childName: string };

/** Fresh customer with a child copied from the seeded child's learning profile. */
export async function newCustomerAccount(label: string): Promise<CustomerAccount> {
  const email = `journey-${label}-${randomUUID()}@famy-local-ci.test`;
  const fullName = `عميلة ${label} تجربة`;
  const created = await db.auth.admin.createUser({
    email,
    email_confirm: true,
    password: LOCAL_CI_PASSWORD,
    user_metadata: { signup_role: "customer", full_name: fullName },
  });
  if (created.error || !created.data.user) throw created.error ?? new Error("createUser failed");
  const userId = created.data.user.id;
  // Same profile basics the seeded parent has (phone, gender, birth date, governorate).
  const { data: parent } = await db.auth.admin.listUsers({ perPage: 200 });
  const parentId = parent.users.find((u) => u.email === LOCAL_CI_USERS.customer.email)!.id;
  const { data: seeded, error: pErr } = await db.from("profiles").select("*").eq("id", parentId).single();
  if (pErr) throw pErr;
  const copy: Record<string, unknown> = { phone: testPhone() };
  for (const k of ["gender", "date_of_birth", "governorate", "preferred_language"]) {
    if (k in seeded && seeded[k] != null) copy[k] = seeded[k];
  }
  const up = await db.from("profiles").update(copy).eq("id", userId);
  if (up.error) throw up.error;

  const { data: child, error: cErr } = await db
    .from("family_members")
    .select("relationship, date_of_birth, education_curriculum_id, education_level_id, grade_confirmed_for_year")
    .eq("customer_id", parentId)
    .eq("full_name", LOCAL_CI_CHILD.fullName)
    .single();
  if (cErr) throw cErr;
  const childName = "سليم";
  const ins = await db.from("family_members").insert({ ...child, customer_id: userId, full_name: `${childName} التجربة`, is_active: true });
  if (ins.error) throw ins.error;

  const client = createClient(process.env.LOCAL_SUPABASE_URL!, process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const signIn = await client.auth.signInWithPassword({ email, password: LOCAL_CI_PASSWORD });
  if (signIn.error || !signIn.data.session) throw signIn.error ?? new Error("sign-in failed");
  return { email, userId, fullName, client, session: signIn.data.session, childName };
}

export const openAsCustomer = (browser: Browser, a: CustomerAccount) => openAsProvider(browser, a);

export async function creditWallet(customerId: string, amount: number) {
  const { error } = await authenticatedClient("admin").rpc("admin_wallet_adjust", {
    p_customer_id: customerId,
    p_direction: "credit",
    p_amount: amount,
    p_category: "gift",
    p_note: "رصيد تجربة رحلة الدفع",
    p_booking_id: null,
    p_idempotency_key: `journey-${randomUUID()}`,
  });
  if (error) throw new Error(`admin_wallet_adjust: ${error.message}`);
}

export async function walletAvailable(customerId: string) {
  const { data, error } = await db.rpc("customer_wallet_balance_internal", { p_customer_id: customerId });
  if (error) throw error;
  return Number(data ?? 0);
}

/** "250 ج.م" → 250 (Latin or Arabic-Indic digits). */
export function egp(text: string): number {
  const digits = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const m = digits.match(/([\d.,]+)\s*ج\.م/);
  if (!m) throw new Error(`no price in: ${text}`);
  return Number(m[1].replace(/,/g, ""));
}

export const money = (v: number) => new RegExp(`${v.toLocaleString("en-US")}(\\.00)?\\s*ج\\.م|${v}(\\.00)?\\s*ج\\.م`);

/** Many journeys book the same tutor: takes the first day (from day 3 on) with a free time. */
export async function pickFreeLessonTime(page: Page) {
  const days = page.getByText("اختر اليوم").locator("xpath=..").getByRole("button");
  const slots = page.getByText("اختر الموعد").locator("xpath=..").getByRole("button").and(page.locator(":enabled"));
  await pwExpect(days.first()).toBeVisible();
  const dayCount = await days.count();
  let picked = false;
  for (let i = 3; i < dayCount && !picked; i += 1) {
    await days.nth(i).click();
    // Wait until the day's slots (or the «no free times» line) have rendered before counting.
    const noSlots = page.getByText("لا توجد مواعيد متاحة في هذا اليوم، جرب يوما آخر");
    await pwExpect(slots.first().or(noSlots)).toBeVisible({ timeout: 15_000 });
    if ((await slots.count()) > 0) {
      await slots.first().click();
      picked = true;
    }
  }
  if (!picked) throw new Error("the languages tutor has no free time in the days offered");
}

/** Real request flow on /online/tutors (journey d3): English lesson with the seeded tutor. */
export async function requestLanguageLesson(page: Page, childName: string) {
  await page.goto("/online/tutors");
  await page.getByRole("group", { name: "نوع الحصة" }).getByRole("button", { name: "تعلم لغات", exact: true }).click();
  await page.getByRole("group", { name: "لمن الحجز؟" }).getByRole("button", { name: childName }).click();
  await page.getByRole("group", { name: "اللغة" }).getByRole("button", { name: "إنجليزي" }).click();
  await page.getByRole("group", { name: "المستوى" }).getByRole("button", { name: "مبتدئ" }).click();
  const card = page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.langTutor.fullName) }).first();
  await pwExpect(card).toBeVisible({ timeout: 30_000 });
  await card.click();
  await pwExpect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}\/request/);
  await page.getByRole("group", { name: "لمن الحجز؟" }).getByRole("button", { name: childName }).click();
  await page.getByRole("button", { name: /60 دقيقة/ }).click();
  await pickFreeLessonTime(page);
  await page.getByRole("button", { name: "اطلب حصة" }).click();
  await pwExpect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/, { timeout: 30_000 });
  return page.url().match(/lessons\/([0-9a-f-]{36})/)![1];
}

export async function bookingRow(id: string) {
  const { data, error } = await db
    .from("bookings")
    .select("id, status, price_total, start_at, end_at, service_mode")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as { id: string; status: string; price_total: number; start_at: string; end_at: string; service_mode: string };
}

export async function latestPayment(bookingId: string) {
  const { data, error } = await db
    .from("payments")
    .select("id, status, amount, payment_method_type, metadata")
    .eq("booking_id", bookingId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as { id: string; status: string; amount: number; payment_method_type: string; metadata: unknown } | null;
}

/** See the file header: the same RPCs the checkout server and the Paymob webhook call. */
export async function simulatePaymobCardCapture(paymentId: string, amountEgp: number) {
  const reserve = await db.rpc("paymob_reserve_checkout", { p_payment_id: paymentId, p_channel: "card" });
  if (reserve.error) throw new Error(`paymob_reserve_checkout: ${reserve.error.message}`);
  const orderId = 900_000_000 + Math.floor(Math.random() * 90_000_000);
  const integrationId = 4_000_001;
  const store = await db.rpc("paymob_store_checkout_intention", {
    p_payment_id: paymentId,
    p_intention_id: `local-${orderId}`,
    p_checkout_url: `https://accept.paymob.com/unifiedcheckout/?local=${orderId}`,
    p_order_id: orderId,
    p_integration_id: integrationId,
    p_extra_metadata: { local_journey: true },
  });
  if (store.error) throw new Error(`paymob_store_checkout_intention: ${store.error.message}`);
  const txId = orderId + 1;
  const hook = await db.rpc("paymob_apply_transaction_webhook", {
    p_paymob_transaction_id: txId,
    p_order_id: orderId,
    p_integration_id: integrationId,
    p_currency: "EGP",
    p_success: true,
    p_pending: false,
    p_amount_cents: Math.round(amountEgp * 100),
    p_provider_ref: String(txId),
    p_metadata: { paymob_transaction_id: txId, paymob_order_id: orderId, paymob_success: true, paymob_pending: false },
  });
  if (hook.error) throw new Error(`paymob_apply_transaction_webhook: ${hook.error.message}`);
  return hook.data;
}

/** The seeded languages tutor, signed in with a password session. */
export async function langTutorAccount(): Promise<ProviderAccount> {
  const client = createClient(process.env.LOCAL_SUPABASE_URL!, process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const t = LOCAL_CI_USERS.langTutor;
  const signIn = await client.auth.signInWithPassword({ email: t.email, password: LOCAL_CI_PASSWORD });
  if (signIn.error || !signIn.data.session) throw signIn.error ?? new Error("tutor sign-in failed");
  return { email: t.email, userId: signIn.data.user!.id, fullName: t.fullName, client, session: signIn.data.session };
}

export async function openAsLangTutor(browser: Browser) {
  return openAsProvider(browser, await langTutorAccount());
}

/** The seeded languages tutor accepts the request on the real lesson page. */
export async function tutorAccepts(browser: Browser, bookingId: string) {
  const { page, context } = await openAsLangTutor(browser);
  await page.goto(`/online/lessons/${bookingId}`);
  await page.getByRole("button", { name: "اقبل الطلب", exact: true }).click();
  await pwExpect.poll(async () => (await bookingRow(bookingId)).status, { timeout: 30_000 }).toBe("confirmed");
  await snap(page, `tutor-accepted-${bookingId.slice(0, 8)}`);
  await context.close();
}

/** Moves a lesson so it starts in `minutes` (time passing; no product UI). */
export async function shiftLessonStart(bookingId: string, minutes: number) {
  const b = await bookingRow(bookingId);
  const dur = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
  const start = new Date(Date.now() + minutes * 60_000);
  const { error } = await db
    .from("bookings")
    .update({ start_at: start.toISOString(), end_at: new Date(start.getTime() + dur).toISOString() })
    .eq("id", bookingId);
  if (error) throw new Error(`shift start: ${error.message}`);
}
