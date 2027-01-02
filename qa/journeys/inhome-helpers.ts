/**
 * Helpers for the in-home journeys (d-home, e-home, f-home, g-home) and admin money (h).
 *
 * Setup without a product UI (documented per spec header):
 *  - approvedSitter: a fresh provider applies through the same RPCs the wizard calls
 *    (submitInHomeAndTeachingApplication: hourly babysitting priced by the provider at
 *    250 ج.م/h, the seed-aligned sitter) in the customer's area. The admin approval and the
 *    sitter's working hours then go through the REAL admin and /pro/setup/hours screens
 *    (journey d2). The babysitting zone link is an admin catalog setting (journey b).
 *  - newInHomeCustomer: a fresh customer (payments-helpers newCustomerAccount) plus a copy
 *    of the seeded parent's default address (address entry needs a map pin) and a young
 *    child in the sitter's age groups.
 */
import type { Browser, Page } from "@playwright/test";
import {
  expect,
  db,
  openAs,
  snap,
  serviceBySlug,
  newProviderAccount,
  submitInHomeAndTeachingApplication,
  openAsProvider,
  loadedBookingDays,
  customerZoneNameAr,
  type ProviderAccount,
  acceptAndApprove,
} from "./fixtures";
import { LOCAL_CI_USERS } from "../local-ci/fixtures.mjs";
import { newCustomerAccount, egp, type CustomerAccount } from "./payments-helpers";

export const SITTER_HOURLY = 250;

export async function approvedSitter(browser: Browser, label: string) {
  const sitting = await serviceBySlug("hourly-babysitting");
  const { data: zones } = await db.from("zones").select("id").eq("is_active", true);
  const zs = await db.from("zone_services").upsert(
    (zones ?? []).map((z) => ({ zone_id: z.id, service_id: sitting.id })),
    { onConflict: "zone_id,service_id", ignoreDuplicates: true },
  );
  if (zs.error) throw zs.error;
  const account = await newProviderAccount(label);
  const zoneNameAr = await customerZoneNameAr();
  const { data: zone, error: zErr } = await db
    .from("zones")
    .select("id")
    .eq("name_ar", zoneNameAr!)
    .single();
  if (zErr) throw zErr;
  const app = await submitInHomeAndTeachingApplication(account, { zoneId: zone.id });
  await approveWithWorkingHours(browser, account, app.providerId);
  return { account, providerId: app.providerId, serviceId: sitting.id };
}

/** The real admin approval on the provider review page. */
export async function adminApproves(
  browser: Browser,
  account: ProviderAccount,
  providerId: string,
) {
  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${providerId}`);
  await expect(admin.page.getByRole("heading", { name: account.fullName })).toBeVisible({
    timeout: 30_000,
  });
  await acceptAndApprove(admin.page);
  await expect(admin.page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد")).toBeVisible(
    { timeout: 30_000 },
  );
  await admin.context.close();
}

/** The admin approval, then the provider's own working hours screen (every day). */
export async function approveWithWorkingHours(
  browser: Browser,
  account: ProviderAccount,
  providerId: string,
) {
  await adminApproves(browser, account, providerId);
  const pro = await openAsProvider(browser, account);
  await pro.page.goto("/pro");
  await pro.page
    .getByRole("link", { name: "حدد مواعيد العمل" })
    .or(pro.page.getByRole("button", { name: "حدد مواعيد العمل" }))
    .first()
    .click();
  for (const day of ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"]) {
    await pro.page.getByRole("button", { name: day, exact: true }).click();
  }
  await pro.page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(pro.page).not.toHaveURL(/\/pro\/setup\/hours/, { timeout: 30_000 });
  await pro.context.close();
}

async function seededParentId() {
  const { data } = await db.auth.admin.listUsers({ perPage: 200 });
  return data.users.find((u) => u.email === LOCAL_CI_USERS.customer.email)!.id;
}

export type InHomeCustomer = CustomerAccount & { kidName: string };

export async function newInHomeCustomer(label: string): Promise<InHomeCustomer> {
  const customer = await newCustomerAccount(label);
  const parentId = await seededParentId();
  const { data: addresses, error } = await db.from("addresses").select("*").eq("is_default", true);
  if (error) throw error;
  const src = (addresses ?? []).find((a: Record<string, unknown>) =>
    Object.values(a).includes(parentId),
  ) as Record<string, unknown> | undefined;
  if (!src) throw new Error("seeded parent has no default address");
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === "id" || k === "created_at" || k === "updated_at") continue;
    copy[k] = v === parentId ? customer.userId : v;
  }
  const ins = await db.from("addresses").insert(copy);
  if (ins.error) throw ins.error;
  // A 40-day-old baby: inside the age group the fixture sitter takes (the first active
  // child_age_groups row, newborns 0-2 months), also on a booking two weeks out.
  const dob = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
  const kidName = "ليلى";
  const kid = await db.from("family_members").insert({
    customer_id: customer.userId,
    full_name: `${kidName} التجربة`,
    relationship: "daughter",
    date_of_birth: dob,
    is_active: true,
  });
  if (kid.error) throw kid.error;
  return { ...customer, kidName };
}

export type PayChoice = "cash" | "instapay" | "wallet";

/** Babysitting chips on «العنوان والمستفيد» (#1100: one home-presence question). */
export async function answerBabysittingBookWhereWho(
  page: Page,
  kidName: string,
  opts?: { note?: string; home?: "alone" | "family_present" },
) {
  const home = opts?.home ?? "family_present";
  await page
    .getByRole("group", { name: "أي من أطفالك؟" })
    .getByRole("button", { name: new RegExp(kidName) })
    .click();
  if (opts?.note) {
    await page.getByRole("textbox").first().fill(opts.note);
  }
  await page
    .getByRole("group", { name: "المطلوب من الجليسة" })
    .getByRole("button", { name: "اللعب" })
    .click();
  const homeButton = home === "alone" ? "الجليسة وحدها مع الأطفال" : "يوجد شخص بالغ من العائلة";
  await page
    .getByRole("group", { name: "من الموجود في المنزل؟" })
    .getByRole("button", { name: homeButton })
    .click();
  if (home === "alone") {
    await expect(page.getByText(/كاميرات المراقبة/).first()).toBeVisible();
  }
  await page
    .getByRole("group", { name: "هل توجد حيوانات أليفة؟" })
    .getByRole("button", { name: "لا", exact: true })
    .click();
}

/**
 * The real in-home booking flow at /book/<providerId> for the fixture sitter: 4 hours,
 * a day three days out (first free time), the saved address, the baby, the babysitting
 * questions, supervision, then the payment choice and «تأكيد الحجز». Returns the booking
 * id and the total the customer saw on the review screen and on the confirm button.
 */
export async function bookSitter(
  page: Page,
  providerId: string,
  kidName: string,
  pay: PayChoice,
  shot: string,
  home: "alone" | "family_present" = "family_present",
) {
  await page.goto(`/book/${providerId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: /جليسة أطفال بالساعة/ })).toContainText(
    `${SITTER_HOURLY} ج.م`,
  );
  await page.getByRole("button", { name: "اختر الموعد" }).click();

  await expect(page.getByRole("heading", { name: "متى؟", level: 1 })).toBeVisible();
  const days = await loadedBookingDays(page);
  const slot = page.getByRole("button", { name: /^\d{1,2}:\d{2} (ص|م)$/ }).first();
  let picked = false;
  for (let i = 3; i < 12 && !picked; i += 1) {
    await days.nth(i).click();
    await expect(days.nth(i)).toHaveAttribute("aria-pressed", "true");
    try {
      await slot.waitFor({ timeout: 15_000 });
      picked = true;
    } catch {
      picked = false;
    }
  }
  if (!picked) throw new Error("the sitter has no free time in the days offered");
  await slot.click();
  await page.getByRole("button", { name: "أكد تفاصيل الزيارة" }).click();

  await expect(page.getByRole("heading", { name: "العنوان والمستفيد", level: 1 })).toBeVisible();
  await answerBabysittingBookWhereWho(page, kidName, { home });
  await page.getByRole("button", { name: "راجع وأكد" }).click();

  await expect(page.getByRole("heading", { name: "راجع وأكد", level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  if (home === "alone") {
    await expect(page.getByText("كاميرات مراقبة تعمل في أماكن الأطفال").first()).toBeVisible();
  }
  if (pay === "instapay") await page.getByRole("button", { name: /إنستاباي/ }).click();
  if (pay === "cash") await page.getByRole("button", { name: /الدفع نقدا عند الزيارة/ }).click();
  if (pay === "wallet") {
    const toggle = page.getByTestId("pay-wallet");
    if (
      (await toggle.getAttribute("aria-pressed")) === "false" ||
      (await toggle.getAttribute("aria-checked")) === "false"
    ) {
      await toggle.click();
    }
  }
  const main = page.getByRole("main");
  await expect(main.getByText(`${SITTER_HOURLY} ج.م × 4 ساعات`)).toBeVisible();
  const reviewText = await main.innerText();
  const totalMatch = reviewText.match(/الإجمالي\s*([\d,.]+\s*ج\.م)/);
  if (!totalMatch) throw new Error(`no total on the review screen: ${reviewText}`);
  const shownTotal = egp(totalMatch[1]);
  await snap(page, `${shot}-review`);
  const confirm = page.getByRole("button", { name: /^(تأكيد الحجز|ادفع)/ });
  await confirm.click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const bookingId = page.url().match(/booking\/([0-9a-f-]{36})/)![1];
  return { bookingId, shownTotal, reviewText };
}

/** Time passing (no product UI): the visit starts `minutes` from now, same length. */
export async function shiftVisit(
  bookingId: string,
  minutes: number,
  extra: Record<string, unknown> = {},
) {
  const { data: b, error } = await db
    .from("bookings")
    .select("start_at, end_at")
    .eq("id", bookingId)
    .single();
  if (error) throw error;
  const dur = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
  const start = new Date(Date.now() + minutes * 60_000);
  const up = await db
    .from("bookings")
    .update({
      start_at: start.toISOString(),
      end_at: new Date(start.getTime() + dur).toISOString(),
      ...extra,
    })
    .eq("id", bookingId);
  if (up.error) throw new Error(`shift visit: ${up.error.message}`);
}

/** The sitter accepts the request on her real booking page. */
export async function sitterAccepts(browser: Browser, account: ProviderAccount, bookingId: string) {
  const pro = await openAsProvider(browser, account);
  await pro.page.goto(`/pro/booking/${bookingId}`);
  await pro.page.getByRole("button", { name: "اقبل الطلب", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await db.from("bookings").select("status").eq("id", bookingId).single()).data?.status,
      { timeout: 30_000 },
    )
    .toBe("confirmed");
  return pro;
}

export type { ProviderAccount };
