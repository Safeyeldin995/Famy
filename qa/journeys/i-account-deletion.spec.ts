/**
 * Journey (i): account deletion for both roles, through the real screens.
 *
 * How the product deletes: /account/delete (customer) and /pro/account/delete (provider) render
 * AccountDeletionScreen, which reads account_deletion_check and POSTs /api/account/delete, a
 * route of the web app itself (src/routes/api.account.delete.ts, no edge function). That route
 * calls anonymize_account, removes stored files, bans the auth user and scrubs its identities
 * (src/lib/account/accountDeletion.server.ts). The production build in the local stack serves it.
 *
 *  i1 a customer with wallet credit: the screen warns that the balance is lost and needs the
 *     word «حذف» and the wallet confirmation; after deleting, the person is signed out, the
 *     screen shows the signed-out page, the password no longer signs in, and the server
 *     anonymised the profile and deleted the children and addresses.
 *  i2 a provider who applied: deletes from /pro/account/delete; documents are removed, the
 *     provider row is inactive and marked deleted, the profile is anonymised, sign-in fails.
 *  i3 an open booking blocks deletion (account_deletion_has_active_bookings): a fresh provider
 *     (approved in the admin screen, no earnings owed) and the customer of an open online
 *     request both see «أنه حجوزاتك القادمة أولا أو ألغها» and cannot press delete. The
 *     customer then cancels the request on its page. Setup: the request is created with
 *     create_booking as the customer, the same RPC the booking screen calls (journey d).
 *
 * Setup without a product UI: fresh customer + child and wallet credit (payments-helpers.ts);
 * the provider application is submitted through the wizard's RPCs (fixtures.ts, journey a
 * drives the wizard itself). Signing in again is checked with the auth API (same password).
 */
import { createClient } from "@supabase/supabase-js";
import { LOCAL_CI_PASSWORD } from "../local-ci/fixtures.mjs";
import { test, expect, snap, db, openAs, newProviderAccount, openAsProvider, submitInHomeAndTeachingApplication } from "./fixtures";
import { newCustomerAccount, openAsCustomer, creditWallet, money } from "./payments-helpers";

const DELETE_BUTTON = "حذف حسابي نهائيا";

async function cannotSignIn(email: string) {
  const c = createClient(process.env.LOCAL_SUPABASE_URL!, process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await c.auth.signInWithPassword({ email, password: LOCAL_CI_PASSWORD });
  expect(error, "the old password no longer signs in").not.toBeNull();
  expect(data.session).toBeNull();
}

async function profileAfter(userId: string) {
  const { data, error } = await db.from("profiles").select("full_name, phone, avatar_url, deleted_at").eq("id", userId).single();
  if (error) throw error;
  return data;
}

async function signedOutAfterDelete(page: import("@playwright/test").Page, path: string) {
  await expect(page).not.toHaveURL(/account\/delete/, { timeout: 30_000 });
  await page.goto(path);
  await expect(page.getByText("سجل الدخول لحذف الحساب").first(), "the screen is now signed out").toBeVisible({ timeout: 30_000 });
}

test("i1. customer deletes the account: wallet warning, signed out, data anonymised", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await newCustomerAccount("i1");
  await creditWallet(customer.userId, 100);
  const { page, context } = await openAsCustomer(browser, customer);
  await page.goto("/account/delete");
  await expect(page.getByText("ما سيحذف")).toBeVisible({ timeout: 30_000 });
  const del = page.getByRole("button", { name: DELETE_BUTTON });
  await expect(page.getByText(/سيضيع هذا الرصيد/)).toContainText(money(100));
  await page.locator("#delete-confirm").fill("حذف");
  await expect(del, "the wallet loss must be confirmed first").toBeDisabled();
  await page.getByText("أفهم أن رصيد المحفظة سيضيع ولن يسترد").click();
  await expect(del).toBeEnabled();
  await snap(page, "i1-customer-delete-screen");
  await del.click();
  await signedOutAfterDelete(page, "/account/delete");
  await snap(page, "i1-customer-signed-out");
  await context.close();

  await cannotSignIn(customer.email);
  const p = await profileAfter(customer.userId);
  expect(p.full_name).toMatch(/مستخدم محذوف|Deleted user/);
  expect(p.phone).toBeNull();
  expect(p.deleted_at).not.toBeNull();
  const kids = await db.from("family_members").select("id").eq("customer_id", customer.userId);
  expect(kids.data ?? [], "children are deleted").toHaveLength(0);
  const addresses = await db.from("addresses").select("id").eq("user_id", customer.userId);
  expect(addresses.data ?? [], "addresses are deleted").toHaveLength(0);
});

test("i2. provider deletes the account: documents removed, provider inactive, signed out", async ({ browser }) => {
  test.setTimeout(180_000);
  const account = await newProviderAccount("i2");
  const app = await submitInHomeAndTeachingApplication(account);
  const docsBefore = await db.from("provider_documents").select("id").eq("provider_id", app.providerId);
  expect((docsBefore.data ?? []).length).toBeGreaterThan(0);

  const { page, context } = await openAsProvider(browser, account);
  await page.goto("/pro/account/delete");
  await expect(page.getByText("مستندات وصور مقدم الخدمة")).toBeVisible({ timeout: 30_000 });
  const del = page.getByRole("button", { name: DELETE_BUTTON });
  await expect(del).toBeDisabled();
  await page.locator("#delete-confirm").fill("حذف");
  await expect(del).toBeEnabled();
  await snap(page, "i2-provider-delete-screen");
  await del.click();
  await signedOutAfterDelete(page, "/account/delete");
  await snap(page, "i2-provider-signed-out");
  await context.close();

  await cannotSignIn(account.email);
  const p = await profileAfter(account.userId);
  expect(p.full_name).toMatch(/مستخدم محذوف|Deleted user/);
  expect(p.phone).toBeNull();
  expect(p.avatar_url).toBeNull();
  const docs = await db.from("provider_documents").select("id").eq("provider_id", app.providerId);
  expect(docs.data ?? [], "ID documents are deleted").toHaveLength(0);
  const { data: prov } = await db.from("providers").select("is_active, deleted_at").eq("id", app.providerId).single();
  expect(prov).toMatchObject({ is_active: false });
  expect(prov!.deleted_at).not.toBeNull();
});

test("i3. an open booking blocks deletion for the customer and for the provider", async ({ browser }) => {
  test.setTimeout(300_000);
  // A fresh provider, approved in the admin screen, so no earnings are owed to them and the
  // open booking is the only thing that can block deletion.
  const account = await newProviderAccount("i3");
  const app = await submitInHomeAndTeachingApplication(account);
  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${app.providerId}`);
  await expect(admin.page.getByRole("heading", { name: account.fullName })).toBeVisible({ timeout: 30_000 });
  await admin.page.getByRole("button", { name: "الموافقة على الطلب بالكامل" }).first().click();
  await admin.page.getByRole("dialog").getByRole("button", { name: "الموافقة على الطلب بالكامل" }).click();
  await expect(admin.page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد")).toBeVisible({ timeout: 30_000 });
  await admin.context.close();
  const pro = await openAsProvider(browser, account);
  await pro.page.goto("/pro");
  await pro.page.getByRole("link", { name: "حدد مواعيد العمل" }).or(pro.page.getByRole("button", { name: "حدد مواعيد العمل" })).first().click();
  for (const day of ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"]) {
    await pro.page.getByRole("button", { name: day, exact: true }).click();
  }
  await pro.page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(pro.page).not.toHaveURL(/\/pro\/setup\/hours/, { timeout: 30_000 });

  // The open request: create_booking as the customer, with the arguments the booking screen
  // sends (src/lib/db/queries.ts buildCreateBookingRpcArgs). Booking through the UI is journey d.
  const customer = await newCustomerAccount("i3");
  const { data: child } = await db.from("family_members").select("id").eq("customer_id", customer.userId).single();
  const { data: cap } = await db.from("provider_teaching_capabilities").select("id, service_id").eq("provider_id", app.providerId).single();
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const start = new Date(`${day}T12:00:00+02:00`);
  const created = await customer.client.rpc("create_booking", {
    p_provider_id: app.providerId,
    p_service_id: cap!.service_id,
    p_address_id: null,
    p_start_at: start.toISOString(),
    p_end_at: new Date(start.getTime() + 60 * 60_000).toISOString(),
    p_idempotency_key: crypto.randomUUID(),
    p_family_member_id: child!.id,
    p_requirement_selections: [],
    p_teaching_capability_id: cap!.id,
    p_teaching_subject_code: "math",
    p_teaching_curriculum_code: "eg_national_lang",
    p_teaching_level_code: "g7",
    p_service_mode: "online",
  });
  if (created.error) throw new Error(`create_booking: ${created.error.message}`);
  const raw = created.data as unknown;
  const bookingId = (typeof raw === "string" ? raw : (raw as { booking_id?: string; id?: string }).booking_id ?? (raw as { id: string }).id) as string;

  const blocked = (page: import("@playwright/test").Page) => page.getByRole("alert").filter({ hasText: "أنه حجوزاتك القادمة أولا أو ألغها" });
  await pro.page.goto("/pro/account/delete");
  await expect(blocked(pro.page), "the provider sees that the open booking blocks deletion").toBeVisible({ timeout: 30_000 });
  await expect(pro.page.getByText("لديك مستحقات لدى فامي")).toHaveCount(0);
  await expect(pro.page.getByRole("button", { name: DELETE_BUTTON })).toBeDisabled();
  await expect(pro.page.locator("#delete-confirm")).toHaveCount(0);
  await snap(pro.page, "i3-provider-blocked");
  await pro.context.close();

  const { page, context } = await openAsCustomer(browser, customer);
  await page.goto("/account/delete");
  await expect(blocked(page), "the customer sees the same reason").toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: DELETE_BUTTON })).toBeDisabled();
  await expect(page.locator("#delete-confirm")).toHaveCount(0);
  await snap(page, "i3-customer-blocked");

  // Clean up: the customer cancels the open request on its page.
  await page.goto(`/online/lessons/${bookingId}`);
  await page.getByRole("button", { name: /إلغاء (الحصة|الطلب)/ }).first().click();
  const dialog = page.locator("div.fixed.inset-0").filter({ has: page.getByRole("combobox") });
  const select = dialog.getByRole("combobox");
  await expect(select.locator("option:not([disabled])").first()).toBeAttached({ timeout: 15_000 });
  await select.selectOption((await select.locator("option:not([disabled])").first().getAttribute("value"))!);
  await dialog.getByRole("button", { name: /تأكيد/ }).click();
  await expect.poll(async () => (await db.from("bookings").select("status").eq("id", bookingId).single()).data?.status, { timeout: 30_000 }).toBe("cancelled");
  await context.close();

  for (const id of [customer.userId, account.userId]) {
    const { data: still } = await db.from("profiles").select("deleted_at").eq("id", id).single();
    expect(still!.deleted_at, "nothing was deleted").toBeNull();
  }
});
