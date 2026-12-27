/**
 * Issue #1034: admin settings buttons exercised in CI journeys.
 */
import ar from "../../src/lib/i18n/locales/ar";
import { test, expect, db, openAs } from "./fixtures";

const t = ar.admin.cancellationReasons;
const pm = ar.admin.paymentMethods;

test("cancellation reason: create, edit, deactivate", async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const code = `qa_1034_${stamp}`;
  const nameAr = `سبب اختبار 1034 ${stamp}`;
  const nameArEdited = `سبب اختبار 1034 معدل ${stamp}`;
  const nameEn = "QA 1034 reason";
  const nameEnEdited = "QA 1034 reason edited";
  const admin = await openAs(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/cancellation-reasons");
  await page.getByRole("button", { name: t.newReason }).click();
  await page.getByLabel(t.code).fill(code);
  await page.getByLabel(t.nameEn).fill(nameEn);
  await page.getByLabel(t.nameAr).fill(nameAr);
  await page.getByRole("button", { name: t.createReason }).click();
  await expect(page.locator("[data-sonner-toast]").getByText(t.created)).toBeVisible({
    timeout: 30_000,
  });
  await page.getByPlaceholder(t.searchPlaceholder).fill(code);
  const row = page.getByRole("listitem").filter({ hasText: nameAr });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await row.getByRole("button", { name: ar.common.edit }).click();
  const editRow = page.getByRole("listitem").filter({ hasText: code });
  await expect(editRow).toHaveCount(1, { timeout: 30_000 });
  await editRow.getByLabel(t.nameAr).fill(nameArEdited);
  await editRow.getByLabel(t.nameEn).fill(nameEnEdited);
  await editRow.getByRole("button", { name: ar.common.save }).click();
  await page.getByPlaceholder(t.searchPlaceholder).fill(nameArEdited);
  const editedRow = page.getByRole("listitem").filter({ hasText: nameArEdited });
  await expect(editedRow).toHaveCount(1, { timeout: 30_000 });

  await editedRow.getByRole("button", { name: t.deactivate }).click();
  await page
    .getByRole("dialog", { name: t.deactivateConfirmTitle })
    .getByRole("button", { name: t.deactivate })
    .click();
  await expect(editedRow.getByText(t.inactive)).toBeVisible();
  await expect
    .poll(async () => {
      const { data } = await db
        .from("cancellation_reasons")
        .select("name_en, name_ar, is_active")
        .eq("code", code)
        .single();
      return data;
    })
    .toMatchObject({
      name_en: nameEnEdited,
      name_ar: nameArEdited,
      is_active: false,
    });
  await db.from("cancellation_reasons").delete().eq("code", code);
  await admin.context.close();
});

test("payment method: set default then restore previous default", async ({ browser }) => {
  test.setTimeout(180_000);
  const { data: before } = await db.from("payment_methods").select("id, code, is_default");
  expect(before?.length).toBeGreaterThan(0);
  const oldDefault = before!.find((r) => r.is_default)!;
  const suffix = Date.now();
  const code = `qa_pm_1034_${suffix}`;
  const nameAr = `طريقة 1034 ${suffix}`;
  const insert = await db
    .from("payment_methods")
    .insert({
      code,
      name_en: `QA 1034 pm ${suffix}`,
      name_ar: nameAr,
      method_type: "manual_transfer",
      is_active: true,
      is_default: false,
      display_order: 9999,
    })
    .select("id")
    .single();
  expect(insert.error).toBeNull();

  try {
    const admin = await openAs(browser, "admin");
    const { page } = admin;
    await page.goto("/admin/payment-methods");
    await page.getByPlaceholder(ar.admin.cancellationReasons.searchPlaceholder).fill(code);
    const row = page.getByRole("row").filter({ hasText: code });
    await expect(row).toHaveCount(1, { timeout: 30_000 });
    await row.getByRole("button", { name: pm.setDefault }).click();
    const dialog = page.getByRole("dialog", { name: pm.setDefaultConfirmTitle });
    await dialog.getByRole("button", { name: pm.setDefault }).click();
    await expect
      .poll(async () => {
        const { data } = await db
          .from("payment_methods")
          .select("is_default")
          .eq("code", code)
          .single();
        return data?.is_default;
      })
      .toBe(true);

    await page.getByPlaceholder(ar.admin.cancellationReasons.searchPlaceholder).fill(oldDefault.code);
    const oldRow = page.getByRole("row").filter({ hasText: oldDefault.code });
    await expect(oldRow).toHaveCount(1, { timeout: 30_000 });
    await oldRow.getByRole("button", { name: pm.setDefault }).click();
    await page.getByRole("dialog").getByRole("button", { name: pm.setDefault }).click();
    await expect
      .poll(async () => {
        const { data } = await db
          .from("payment_methods")
          .select("is_default")
          .eq("id", oldDefault.id)
          .single();
        return data?.is_default;
      })
      .toBe(true);
    await admin.context.close();
  } finally {
    await db.from("payment_methods").delete().eq("code", code);
    await db.from("payment_methods").update({ is_default: false }).neq("id", oldDefault.id);
    await db.from("payment_methods").update({ is_default: true }).eq("id", oldDefault.id);
  }
});