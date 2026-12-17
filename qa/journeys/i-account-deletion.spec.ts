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
 *  i3 open bookings block deletion (account_deletion_has_active_bookings): a customer with an
 *     open lesson request sees «أنه حجوزاتك القادمة أولا أو ألغها» and cannot press delete.
 *     The tutor it was sent to is blocked too; account_deletion_check tests money owed to the
 *     provider before open bookings, so a tutor with earnings sees «لديك مستحقات لدى فامي».
 *
 * Setup without a product UI: fresh customer + child and wallet credit (payments-helpers.ts);
 * the provider application is submitted through the wizard's RPCs (fixtures.ts, journey a
 * drives the wizard itself). Signing in again is checked with the auth API (same password).
 */
import { createClient } from "@supabase/supabase-js";
import { LOCAL_CI_PASSWORD } from "../local-ci/fixtures.mjs";
import { test, expect, snap, db, newProviderAccount, openAsProvider, submitInHomeAndTeachingApplication } from "./fixtures";
import { newCustomerAccount, openAsCustomer, creditWallet, requestLanguageLesson, openAsLangTutor, money } from "./payments-helpers";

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

test("i3. an open booking blocks deletion for the customer and for the tutor", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await newCustomerAccount("i3");
  const { page, context } = await openAsCustomer(browser, customer);
  await requestLanguageLesson(page, customer.childName);
  await page.goto("/account/delete");
  await expect(page.getByRole("alert").filter({ hasText: "أنه حجوزاتك القادمة أولا أو ألغها" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: DELETE_BUTTON })).toBeDisabled();
  await expect(page.locator("#delete-confirm")).toHaveCount(0);
  await snap(page, "i3-customer-blocked");
  await context.close();

  const tutor = await openAsLangTutor(browser);
  await tutor.page.goto("/pro/account/delete");
  await expect(
    tutor.page.getByRole("alert").filter({ hasText: /أنه حجوزاتك القادمة أولا أو ألغها|لديك مستحقات لدى فامي بصفتك مقدم خدمة/ }),
    "the tutor with an open request is blocked",
  ).toBeVisible({ timeout: 30_000 });
  await expect(tutor.page.locator("#delete-confirm")).toHaveCount(0);
  await expect(tutor.page.getByRole("button", { name: DELETE_BUTTON })).toBeDisabled();
  await snap(tutor.page, "i3-tutor-blocked");
  await tutor.context.close();

  const { data: still } = await db.from("profiles").select("deleted_at").eq("id", customer.userId).single();
  expect(still!.deleted_at, "nothing was deleted").toBeNull();
});
