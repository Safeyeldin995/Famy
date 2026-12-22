/**
 * Admin day: growth, catalogue, settings and system pages, on real routes.
 *
 * Every setting is first given an invalid value (the message shows and the
 * database does not move), then a valid one (saved, still there after a reload).
 * The settings table and every row this spec touches are put back afterwards.
 * Settings that are a plain switch have no invalid value.
 */
import type { Locator, Page } from "@playwright/test";
import ar from "../../src/lib/i18n/locales/ar";
import { test, expect, db, openAs, snap, seed } from "./fixtures";

const s = ar.admin.settings;
const run = Date.now().toString(36);

type Row = Record<string, unknown>;
let settingsBefore: Row[] = [];
let zoneBefore: { id: string; travel_fee: number; name_ar: string } | null = null;
let categoriesBefore: Row[] = [];
let reminderIdsBefore: string[] = [];

async function rows(table: string, columns = "*") {
  const { data, error } = await db.from(table).select(columns);
  if (error) throw error;
  return (data ?? []) as unknown as Row[];
}

async function setting(key: string) {
  const { data, error } = await db.from("settings").select("value").eq("key", key).maybeSingle();
  if (error) throw error;
  return JSON.stringify(data?.value ?? null);
}

async function settingValue(key: string) {
  return JSON.parse(await setting(key)) as Record<string, unknown>;
}

async function admin(browser: import("@playwright/test").Browser, url: string) {
  const session = await openAs(browser, "admin");
  await session.page.goto(url);
  return session.page;
}

/** One collapsible settings card, opened. */
async function card(page: Page, title: string) {
  const details = page
    .locator("details")
    .filter({ has: page.locator("summary").getByText(title, { exact: true }) });
  await expect(details).toBeVisible({ timeout: 30_000 });
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
  return details;
}

const saveButton = (scope: Locator) => scope.getByRole("button", { name: ar.common.save });

/** «حفظ» and then «تأكيد» in the confirm sheet. */
async function confirmSave(page: Page, button: Locator) {
  await button.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: ar.common.confirm, exact: true })
    .click();
}

const toast = (page: Page, text: string) =>
  page.locator("[data-sonner-toast]").getByText(text).first();

test.describe("admin day: growth and settings", () => {
  test.beforeAll(async () => {
    settingsBefore = await rows("settings", "key, value");
    const zone = await db
      .from("zones")
      .select("id, travel_fee, name_ar")
      .eq("name_en", "Local CI Zone")
      .single();
    if (zone.error) throw zone.error;
    zoneBefore = zone.data as unknown as typeof zoneBefore;
    categoriesBefore = await rows("categories", "id, name_ar, name_en, is_active, online_allowed");
    reminderIdsBefore = (await rows("booking_reminder_rules", "id")).map((r) => String(r.id));
  });

  test.afterAll(async () => {
    for (const row of settingsBefore) {
      const { error } = await db.from("settings").upsert(row, { onConflict: "key" });
      if (error) throw error;
    }
    const keys = new Set(settingsBefore.map((r) => r.key));
    for (const row of await rows("settings", "key")) {
      if (!keys.has(row.key)) await db.from("settings").delete().eq("key", String(row.key));
    }
    if (zoneBefore) {
      await db.from("zones").update({ travel_fee: zoneBefore.travel_fee }).eq("id", zoneBefore.id);
    }
    for (const { id, ...values } of categoriesBefore) {
      await db.from("categories").update(values).eq("id", String(id));
    }
    for (const row of await rows("booking_reminder_rules", "id")) {
      if (!reminderIdsBefore.includes(String(row.id))) {
        await db.from("booking_reminder_rules").delete().eq("id", String(row.id));
      }
    }
  });

  test("money: online commission, VAT and platform fee", async ({ browser }) => {
    const page = await admin(browser, "/admin/settings?tab=money");
    const before = await settingValue("billing");

    const commission = await card(page, s.commissionTitle);
    const rate = commission.locator("#online-rate-input");
    await rate.fill("99");
    await expect(commission.getByText(s.invalidPercent50)).toBeVisible();
    await expect(saveButton(commission)).toBeDisabled();
    expect(await settingValue("billing")).toEqual(before);
    await rate.fill("12.5");
    await saveButton(commission).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(ar.adminCatalog.billingConfirm)).toBeVisible();
    await dialog.getByRole("button", { name: ar.common.confirm, exact: true }).click();
    await expect
      .poll(async () => (await settingValue("billing")).commission_percent_online)
      .toBe(12.5);
    expect((await settingValue("billing")).commission_percent).toEqual(before.commission_percent);
    await page.reload();
    await expect((await card(page, s.commissionTitle)).locator("#online-rate-input")).toHaveValue(
      "12.5",
    );

    const billing = await card(page, s.paymentsTitle);
    const saved = await setting("billing");
    await billing.locator("#billing-vatPercent").fill("101");
    await billing.locator("#billing-platformFee").fill("-1");
    await expect(billing.getByText(s.invalidPercent100)).toBeVisible();
    await expect(billing.getByText(s.invalidAmountZeroUp)).toBeVisible();
    await expect(saveButton(billing)).toBeDisabled();
    expect(await setting("billing")).toBe(saved);
    await billing.locator("#billing-vatPercent").fill("13");
    await billing.locator("#billing-platformFee").fill("7");
    await confirmSave(page, saveButton(billing));
    await expect.poll(async () => (await settingValue("billing")).platform_fee).toBe(7);
    expect((await settingValue("billing")).vat_percent).toBe(13);
    await page.reload();
    await expect((await card(page, s.paymentsTitle)).locator("#billing-vatPercent")).toHaveValue(
      "13",
    );
    await snap(page, "settings-money");
  });

  test("money: launch commission and first lesson guarantee", async ({ browser }) => {
    const page = await admin(browser, "/admin/settings?tab=money");

    const launch = await card(page, ar.launchCommission.settings.title);
    const launchBefore = await setting("launch_commission");
    const inPerson = launch.locator("#launch-percent-in-person");
    await inPerson.fill("60");
    await expect(launch.getByText(s.invalidPercent50)).toBeVisible();
    await expect(saveButton(launch)).toBeDisabled();
    expect(await setting("launch_commission")).toBe(launchBefore);
    await inPerson.fill("7");
    await confirmSave(page, saveButton(launch));
    await expect(toast(page, ar.launchCommission.settings.saved)).toBeVisible();
    await page.reload();
    await expect(
      (await card(page, ar.launchCommission.settings.title)).locator("#launch-percent-in-person"),
    ).toHaveValue("7");

    const title = ar.firstLessonGuarantee.settings.title;
    const guarantee = await card(page, title);
    const guaranteeBefore = await setting("first_lesson_guarantee");
    const hours = guarantee.locator("#guarantee-window-hours");
    await hours.fill("500");
    await expect(
      guarantee.getByText(
        ar.adminSettingsUi.wholeRange.replace("{{min}}", "1").replace("{{max}}", "168"),
      ),
    ).toBeVisible();
    await expect(saveButton(guarantee)).toBeDisabled();
    expect(await setting("first_lesson_guarantee")).toBe(guaranteeBefore);
    await hours.fill("47");
    await confirmSave(page, saveButton(guarantee));
    await expect(toast(page, ar.firstLessonGuarantee.settings.saved)).toBeVisible();
    await page.reload();
    await expect((await card(page, title)).locator("#guarantee-window-hours")).toHaveValue("47");
  });

  test("money: cancellation policy and provider settlement", async ({ browser }) => {
    const page = await admin(browser, "/admin/settings?tab=money");

    const cancel = await card(page, s.cancellationTitle);
    const before = await setting("cancellation_policy");
    await cancel.locator("#cancel-in-person-value").fill("-1");
    await confirmSave(page, saveButton(cancel));
    await expect(toast(page, s.cancellationInvalid)).toBeVisible();
    expect(await setting("cancellation_policy")).toBe(before);
    await cancel.locator("#cancel-in-person-value").fill("17");
    await confirmSave(page, saveButton(cancel));
    await expect(toast(page, s.saved)).toBeVisible();
    await page.reload();
    await expect(
      (await card(page, s.cancellationTitle)).locator("#cancel-in-person-value"),
    ).toHaveValue("17");

    const settlement = await card(page, s.providerSettlementTitle);
    const settlementBefore = await setting("provider_settlement");
    const limit = settlement.getByLabel(s.cashDebtLimit);
    await limit.fill("0");
    await confirmSave(page, saveButton(settlement));
    await expect(toast(page, s.providerSettlementInvalid)).toBeVisible();
    expect(await setting("provider_settlement")).toBe(settlementBefore);
    await limit.fill("950");
    await confirmSave(page, saveButton(settlement));
    await expect
      .poll(async () => (await settingValue("provider_settlement")).cash_debt_limit)
      .toBe(950);
    await page.reload();
    await expect(
      (await card(page, s.providerSettlementTitle)).getByLabel(s.cashDebtLimit),
    ).toHaveValue("950");
  });

  test("booking: companion price range, booking expiry and review time", async ({ browser }) => {
    const page = await admin(browser, "/admin/settings?tab=booking");

    const elder = await card(page, s.elderCareTitle);
    const range = elder.getByTestId("companion-price-range");
    const rangeBefore = await setting("elder_care_companion_price_range");
    await range.getByLabel(s.companionPriceMin).fill("500");
    await range.getByLabel(s.companionPriceMax).fill("100");
    await confirmSave(page, saveButton(range));
    await expect(range.getByRole("alert")).toHaveText(s.companionPriceInvalid);
    expect(await setting("elder_care_companion_price_range")).toBe(rangeBefore);
    await range.getByLabel(s.companionPriceMin).fill("110");
    await range.getByLabel(s.companionPriceMax).fill("220");
    await confirmSave(page, saveButton(range));
    await expect(toast(page, s.saved)).toBeVisible();
    await page.reload();
    await expect((await card(page, s.elderCareTitle)).getByLabel(s.companionPriceMax)).toHaveValue(
      "220",
    );

    // A switch has no invalid value: flip it, see it saved, and see it after a reload.
    const companions = (await card(page, s.elderCareTitle)).getByRole("checkbox");
    const was = await companions.isChecked();
    await companions.setChecked(!was);
    await confirmSave(page, saveButton(await card(page, s.elderCareTitle)).first());
    await expect
      .poll(async () => JSON.parse(await setting("elder_care_allow_companions")))
      .toBe(!was);
    await page.reload();
    await expect((await card(page, s.elderCareTitle)).getByRole("checkbox")).toBeChecked({
      checked: !was,
    });

    const expiry = await card(page, s.bookingExpiryTitle);
    const expiryBefore = await setting("booking_expiry");
    await expiry.getByLabel(s.pendingTtlHours).fill("0");
    await confirmSave(page, saveButton(expiry));
    await expect(expiry.getByText(s.pendingTtlMin)).toBeVisible();
    expect(await setting("booking_expiry")).toBe(expiryBefore);
    await expiry.getByLabel(s.pendingTtlHours).fill("31");
    await confirmSave(page, saveButton(expiry));
    await expect
      .poll(async () => (await settingValue("booking_expiry")).pending_ttl_hours)
      .toBe(31);
    await page.reload();
    await expect(
      (await card(page, s.bookingExpiryTitle)).getByLabel(s.pendingTtlHours),
    ).toHaveValue("31");

    const sla = await card(page, s.providerReviewSlaTitle);
    const hours = sla.getByLabel(s.providerReviewSlaHours);
    const slaRows = JSON.stringify(await rows("settings", "key, value"));
    await hours.fill("200");
    await confirmSave(page, saveButton(sla));
    await expect(toast(page, s.providerReviewSlaInvalid)).toBeVisible();
    expect(JSON.stringify(await rows("settings", "key, value"))).toBe(slaRows);
    await hours.fill("31");
    await confirmSave(page, saveButton(sla));
    await expect
      .poll(async () => JSON.stringify(await rows("settings", "key, value")))
      .not.toBe(slaRows);
    await page.reload();
    await expect(
      (await card(page, s.providerReviewSlaTitle)).getByLabel(s.providerReviewSlaHours),
    ).toHaveValue("31");
  });

  test("booking: categories, service areas and reminders", async ({ browser }) => {
    const page = await admin(browser, "/admin/settings?tab=booking");

    const categories = await card(page, s.categoriesTitle);
    const before = JSON.stringify(await rows("categories", "id, name_ar"));
    await categories.getByRole("button", { name: ar.common.edit }).first().click();
    const nameAr = categories.getByPlaceholder(ar.admin.cancellationReasons.nameAr);
    const original = await nameAr.inputValue();
    await nameAr.fill("");
    await expect(categories.getByText(s.categoryNameArRequired)).toBeVisible();
    await expect(saveButton(categories)).toBeDisabled();
    expect(JSON.stringify(await rows("categories", "id, name_ar"))).toBe(before);
    await nameAr.fill(`${original} معدلة`);
    await confirmSave(page, saveButton(categories));
    await expect(categories.getByText(`${original} معدلة`)).toBeVisible();
    await page.reload();
    await expect(
      (await card(page, s.categoriesTitle)).getByText(`${original} معدلة`),
    ).toBeVisible();

    const areas = await card(page, s.serviceAreasTitle);
    const areasBefore = await setting("service_areas");
    const row = areas.locator("li").first();
    const toggle = row.getByRole("button");
    const label = (await toggle.innerText()).trim();
    await confirmSave(page, toggle);
    await expect.poll(() => setting("service_areas")).not.toBe(areasBefore);
    await page.reload();
    const after = (await card(page, s.serviceAreasTitle)).locator("li").first().getByRole("button");
    await expect(after).not.toHaveText(label);
    await confirmSave(page, after);
    await expect(after).toHaveText(label);

    const reminders = await card(page, s.remindersTitle);
    const count = (await rows("booking_reminder_rules", "id")).length;
    const input = reminders.getByPlaceholder(s.minutesBeforeStart);
    const add = reminders.getByRole("button", { name: s.addRule });
    await input.fill("0");
    await confirmSave(page, add);
    await expect(toast(page, s.leadTimeError)).toBeVisible();
    expect((await rows("booking_reminder_rules", "id")).length).toBe(count);
    await input.fill("77");
    await confirmSave(page, add);
    const rule = reminders.locator("li").filter({ hasText: "77" });
    await expect(rule).toBeVisible();
    await confirmSave(page, rule.getByRole("button", { name: s.disable }));
    await expect(rule.getByRole("button", { name: s.enable })).toBeVisible();
    await page.reload();
    await expect(
      (await card(page, s.remindersTitle)).locator("li").filter({ hasText: "77" }),
    ).toBeVisible();
  });

  test("app: versions, store links, maintenance, release switch and support", async ({
    browser,
  }) => {
    const page = await admin(browser, "/admin/settings?tab=app");

    const release = await card(page, s.appReleaseTitle);
    const before = JSON.stringify(await rows("settings", "key, value"));
    const latest = release.getByLabel(s.appReleaseLatestAndroid);
    const original = await latest.inputValue();
    await latest.fill("abc");
    await expect(release.getByText(s.appReleaseInvalidVersion)).toBeVisible();
    await confirmSave(page, saveButton(release));
    await expect(toast(page, s.appReleaseInvalidVersion)).toBeVisible();
    await latest.fill(original);
    const play = release.getByLabel(s.storeLinksPlay);
    await play.fill("http://example.com");
    await expect(release.getByText(s.storeLinksInvalidUrl)).toBeVisible();
    await confirmSave(page, saveButton(release));
    expect(JSON.stringify(await rows("settings", "key, value"))).toBe(before);

    // Maintenance locks users out: the confirm says so, and cancelling saves nothing.
    await play.fill("https://play.google.com/store/apps/details?id=com.famy.app");
    await release.getByRole("checkbox").check();
    await saveButton(release).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(s.appReleaseConfirmMaintenanceOn)).toBeVisible();
    await dialog.getByRole("button", { name: ar.common.cancel }).click();
    expect(JSON.stringify(await rows("settings", "key, value"))).toBe(before);
    await release.getByRole("checkbox").uncheck();
    await latest.fill("9.9.9");
    await confirmSave(page, saveButton(release));
    await expect(toast(page, s.appReleaseSaved)).toBeVisible();
    await page.reload();
    const reloaded = await card(page, s.appReleaseTitle);
    await expect(reloaded.getByLabel(s.appReleaseLatestAndroid)).toHaveValue("9.9.9");
    await expect(reloaded.getByLabel(s.storeLinksPlay)).toHaveValue(/com\.famy\.app/);

    const features = await card(page, s.releaseFeaturesTitle);
    const online = features.getByRole("checkbox");
    const was = await online.isChecked();
    await online.setChecked(!was);
    await confirmSave(page, saveButton(features));
    await expect(toast(page, s.saved)).toBeVisible();
    await page.reload();
    const again = (await card(page, s.releaseFeaturesTitle)).getByRole("checkbox");
    await expect(again).toBeChecked({ checked: !was });
    await again.setChecked(was);
    await confirmSave(page, saveButton(await card(page, s.releaseFeaturesTitle)));
    await expect(toast(page, s.saved)).toBeVisible();
    await page.reload();
    await expect((await card(page, s.releaseFeaturesTitle)).getByRole("checkbox")).toBeChecked({
      checked: was,
    });

    const support = await card(page, s.supportContactTitle);
    const supportBefore = JSON.stringify(await rows("settings", "key, value"));
    const phone = support.getByLabel(s.supportContactPhone);
    await phone.fill("abc");
    await expect(support.getByText(s.supportContactInvalid).first()).toBeVisible();
    await confirmSave(page, saveButton(support));
    expect(JSON.stringify(await rows("settings", "key, value"))).toBe(supportBefore);
    await phone.fill("01012345678");
    await confirmSave(page, saveButton(support));
    await expect
      .poll(async () => JSON.stringify(await rows("settings", "key, value")))
      .not.toBe(supportBefore);
    await page.reload();
    await expect(
      (await card(page, s.supportContactTitle)).getByLabel(s.supportContactPhone),
    ).toHaveValue(/1012345678/);
  });

  test("app: legal text needs both languages", async ({ browser }) => {
    const page = await admin(browser, "/admin/settings?tab=app");
    const content = await card(page, s.platformContentTitle);
    // The first editor is the terms: legal text, so both languages are required.
    const terms = content.locator("div.rounded-xl").filter({ hasText: s.contentTerms }).first();
    const [en, arabic] = [terms.locator("textarea").nth(0), terms.locator("textarea").nth(1)];
    await expect(arabic).toBeVisible();
    const before = await setting("content_terms");
    await en.fill(`Terms ${run}`);
    await arabic.fill("");
    await confirmSave(page, saveButton(terms));
    await expect(terms.getByRole("alert")).toHaveText(s.contentBothLanguagesRequired);
    expect(await setting("content_terms")).toBe(before);
    await arabic.fill(`شروط ${run}`);
    await confirmSave(page, saveButton(terms));
    await terms.getByRole("alertdialog").getByRole("button", { name: ar.common.confirm }).click();
    await expect.poll(() => setting("content_terms")).toContain(run);
    await page.reload();
    await expect((await card(page, s.platformContentTitle)).locator("textarea").nth(1)).toHaveValue(
      `شروط ${run}`,
    );
  });

  test("promo code: invalid, created, then disabled", async ({ browser }) => {
    const page = await admin(browser, "/admin/promo-codes");
    const code = `DAY${run.toUpperCase()}`;
    const t = ar.admin.promoCodes;
    await page.getByRole("button", { name: t.newPromo }).click();
    const form = page.getByRole("heading", { name: t.newPromoTitle }).locator("xpath=..");
    const count = (await rows("promo_codes", "id")).length;
    await form.getByRole("button", { name: t.createPromo }).click();
    await expect(form.getByText(t.codeRequired)).toBeVisible();
    await expect(form.getByText(ar.admin.services.mustBeGreaterThanZero)).toBeVisible();
    expect((await rows("promo_codes", "id")).length).toBe(count);

    await form.getByLabel(ar.admin.cancellationReasons.code).fill(code);
    await form.getByLabel(t.discountEgp).fill("15");
    await form.getByRole("button", { name: t.createPromo }).click();
    await expect(toast(page, t.created)).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: code });
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: ar.admin.cancellationReasons.deactivate }).click();
    const dialog = page.getByRole("dialog", { name: t.deactivateConfirmTitle });
    await expect(dialog.getByText(t.deactivateConfirmBody)).toBeVisible();
    await dialog.getByRole("button", { name: ar.admin.cancellationReasons.deactivate }).click();
    await expect(toast(page, t.deactivated)).toBeVisible();
    await expect(row.getByText(ar.admin.cancellationReasons.inactive)).toBeVisible();
    const { data } = await db.from("promo_codes").select("is_active").eq("code", code).single();
    expect(data?.is_active).toBe(false);
    await snap(page, "settings-promo-codes");
    await db.from("promo_codes").delete().eq("code", code);
  });

  test("payment method: invalid, created, then disabled", async ({ browser }) => {
    const page = await admin(browser, "/admin/payment-methods");
    const t = ar.admin.paymentMethods;
    const code = `day_${run}`;
    await page.getByRole("button", { name: t.newMethod }).click();
    const form = page.getByRole("heading", { name: t.newMethodTitle }).locator("xpath=..");
    const count = (await rows("payment_methods", "id")).length;
    await form.getByRole("button", { name: t.createMethod }).click();
    await expect(form.getByText(ar.admin.cancellationReasons.codeRequired)).toBeVisible();
    expect((await rows("payment_methods", "id")).length).toBe(count);

    await form.getByLabel(ar.admin.cancellationReasons.code).fill(code);
    await form.getByLabel(ar.admin.cancellationReasons.nameEn).fill(`Day ${run}`);
    await form.getByLabel(ar.admin.cancellationReasons.nameAr).fill(`طريقة ${run}`);
    await form.getByRole("button", { name: t.createMethod }).click();
    await expect(toast(page, t.created)).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: code });
    await row.getByRole("button", { name: ar.admin.cancellationReasons.deactivate }).click();
    const dialog = page.getByRole("dialog", { name: t.deactivateConfirmTitle });
    await dialog.getByRole("button", { name: ar.admin.cancellationReasons.deactivate }).click();
    await expect(toast(page, t.deactivated)).toBeVisible();
    await expect(row.getByText(ar.admin.cancellationReasons.inactive)).toBeVisible();
    await db.from("payment_methods").delete().eq("code", code);
  });

  test("zone: a negative travel fee is refused, a valid one is saved", async ({ browser }) => {
    const page = await admin(browser, "/admin/zones");
    const row = page.getByRole("row").filter({ hasText: zoneBefore!.name_ar });
    await row.getByRole("button", { name: ar.common.edit }).click();
    const form = page.getByRole("heading", { name: zoneBefore!.name_ar }).locator("xpath=..");
    const fee = form.getByLabel(ar.admin.zones.travelFee);
    const read = async () =>
      Number(
        (await db.from("zones").select("travel_fee").eq("id", zoneBefore!.id).single()).data
          ?.travel_fee,
      );
    await fee.fill("-1");
    await saveButton(form).click();
    await expect(form.getByText(ar.admin.services.mustBeZeroOrMore)).toBeVisible();
    expect(await read()).toBe(Number(zoneBefore!.travel_fee));
    await fee.fill("19");
    await saveButton(form).click();
    await expect(toast(page, ar.admin.zones.updated)).toBeVisible();
    expect(await read()).toBe(19);
    await page.reload();
    await page
      .getByRole("row")
      .filter({ hasText: zoneBefore!.name_ar })
      .getByRole("button", { name: ar.common.edit })
      .click();
    await expect(page.getByLabel(ar.admin.zones.travelFee)).toHaveValue("19");
  });

  test("service: invalid, created, then stopped", async ({ browser }) => {
    const page = await admin(browser, "/admin/services");
    const t = ar.admin.services;
    const slug = `day-service-${run}`;
    const add = page.getByRole("button", { name: t.newService });
    await expect(add).toBeEnabled();
    await add.click();
    const sheet = page.getByRole("dialog");
    const count = (await rows("services", "id")).length;
    await sheet.getByRole("button", { name: t.createService }).click();
    await expect(sheet.getByText(t.slugRequired)).toBeVisible();
    expect((await rows("services", "id")).length).toBe(count);

    await sheet.getByLabel(ar.admin.cancellationReasons.nameEn).fill(`Day service ${run}`);
    await sheet.getByLabel(ar.admin.cancellationReasons.nameAr).fill(`خدمة ${run}`);
    await sheet.getByLabel(t.slug).fill(slug);
    await sheet.getByRole("button", { name: t.createService }).click();
    await expect(toast(page, t.created)).toBeVisible();
    try {
      const { data } = await db.from("services").select("is_active").eq("slug", slug).single();
      expect(data?.is_active).toBe(true);
    } finally {
      await db.from("services").delete().eq("slug", slug);
    }
  });

  test("test notification: sent and listed in the log", async ({ browser }) => {
    const page = await admin(browser, "/admin/notifications?tab=setup");
    const t = ar.adminNotif.setup;
    const sent = async () =>
      (
        await db
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", seed.users.admin)
          .eq("type", "admin_test")
      ).count ?? 0;
    const before = await sent();
    const email = page.locator("#admin-test-email");
    const button = page.getByRole("button", { name: t.testButton });
    await email.fill("not-an-email");
    await expect(page.getByText(t.testEmailInvalid)).toBeVisible();
    await expect(button).toBeDisabled();
    expect(await sent()).toBe(before);
    await email.fill("");
    await button.click();
    await expect(page.getByText(ar.adminNotif.channel.push, { exact: true })).toBeVisible();
    await expect.poll(sent).toBe(before + 1);
    await page.getByRole("link", { name: t.testSeeResult }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "إشعار تجريبي من فامي" }).first(),
    ).toBeVisible();
  });

  test("campaign: a draft needs a typed confirm, and can be cancelled", async ({ browser }) => {
    const page = await admin(browser, "/admin/notifications?tab=broadcast");
    const t = ar.admin.campaigns;
    const title = `حملة ${run}`;
    await page.getByPlaceholder(t.titleEnPlaceholder).fill(`Campaign ${run}`);
    await page.getByPlaceholder(t.titleArPlaceholder).fill(title);
    await page.getByPlaceholder(t.bodyEnPlaceholder).fill("Body");
    await page.getByPlaceholder(t.bodyArPlaceholder).fill("نص الحملة");
    await page.getByRole("button", { name: t.saveDraft }).click();
    const row = page.getByRole("row").filter({ hasText: title });
    await row.getByRole("button", { name: t.activate }).click();
    const dialog = page.getByRole("dialog", { name: t.activateConfirmTitle });
    await expect(dialog.getByRole("button", { name: t.activate })).toBeDisabled();
    await dialog.getByRole("button", { name: ar.common.back }).click();
    await row.getByRole("button", { name: ar.common.cancel }).click();
    await expect
      .poll(
        async () =>
          (await db.from("notification_campaigns").select("status").eq("title_ar", title).single())
            .data?.status,
      )
      .toBe("cancelled");
    await expect(row.getByRole("button", { name: t.activate })).toHaveCount(0);
    await db.from("notification_campaigns").delete().eq("title_ar", title);
  });

  test("audit log shows the change, and the system pages load", async ({ browser }) => {
    const session = await openAs(browser, "admin");
    const { page, errors } = session;
    await page.goto("/admin/audit-log");
    await page
      .getByRole("row")
      .nth(1)
      .getByRole("button", { name: ar.admin.auditLog.details })
      .click();
    await expect(page.getByRole("dialog", { name: ar.admin.auditLog.details })).toBeVisible();
    for (const path of ["/admin/monitoring", "/admin/area-requests", "/admin/tutor-demand"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator(".animate-pulse")).toHaveCount(0);
      await snap(page, `settings${path.replace("/admin", "").replace(/\//g, "-")}`);
    }
    expect(errors.readErrors().console).toEqual([]);
  });
});
