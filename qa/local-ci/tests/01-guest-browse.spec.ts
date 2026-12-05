import { test, expect, expectNoErrors } from "./fixtures";
import { captureErrors, type CapturedErrors } from "../../tests/helpers";
import { LOCAL_CI_USERS } from "../fixtures.mjs";

test.describe.serial("guest", () => {
  let profileErrors: CapturedErrors = { console: [], network: [] };

  test("browses online tutors without an account and opens a tutor profile", async ({ page, errors }) => {
    await page.goto("/online/tutors");
    const tutor = page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.tutor.fullName) }).first();
    await expect(tutor).toBeVisible();
    expectNoErrors(errors);

    errors.stopCapture();
    const onProfile = captureErrors(page);
    await tutor.click();
    await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}/);
    await expect(page.getByRole("heading", { name: LOCAL_CI_USERS.tutor.fullName })).toBeVisible();
    await expect(page.getByRole("link", { name: /^احجز مع / }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "تقييمات الطلاب" })).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    profileErrors = onProfile.readErrors();
  });

  // Regression for #565: anon reads reviews without has_role().
  test("the tutor profile loads its reviews for a guest with no failed requests", () => {
    expect(profileErrors.network).toEqual([]);
    expect(profileErrors.console).toEqual([]);
  });
});

test.describe("guest copy (#620)", () => {
  test("a guardian link without a valid token shows a plain message and no action", async ({ page }) => {
    for (const path of ["/parent-guardian/flag", "/parent-guardian/flag?token=abc"]) {
      await page.goto(path);
      await expect(page.getByRole("alert")).toHaveText("هذا الرابط غير صالح أو انتهت صلاحيته");
      await expect(page.getByRole("button", { name: "ليس ابني" })).toHaveCount(0);
    }
  });

  test("the 404 page speaks Egyptian Arabic", async ({ page }) => {
    await page.goto("/online/this-page-does-not-exist");
    await expect(page.getByRole("heading", { name: "هذه الصفحة غير موجودة" })).toBeVisible();
    await expect(page.getByRole("link", { name: "العودة إلى الرئيسية" })).toBeVisible();
  });
});
