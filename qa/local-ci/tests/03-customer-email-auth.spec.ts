import { test, expect, db, expectNoErrors } from "./fixtures";
import { LOCAL_CI_PASSWORD } from "../fixtures.mjs";

const runId = Date.now().toString(36);
const customer = {
  name: "عميل التجربة",
  email: `customer-${runId}@famy-local-ci.test`,
  phone: `0101000${String(Date.now()).slice(-4)}`,
};

test.describe.serial("customer email account on /auth", () => {
  test("signs up with email and completes phone on /setup", async ({ page, errors }) => {
    await page.goto("/auth/signup");
    await expect(page.getByRole("heading", { name: "إنشاء حساب بالبريد" })).toBeVisible();
    await page.getByLabel("الاسم").fill(customer.name);
    await page.getByLabel("البريد الإلكتروني").fill(customer.email);
    await page.getByRole("textbox", { name: "كلمة المرور", exact: true }).fill(LOCAL_CI_PASSWORD);
    await page.getByRole("button", { name: "إنشاء حساب" }).click();

    const { data: users } = await db.auth.admin.listUsers({ perPage: 200 });
    const user = users.users.find((u) => u.email === customer.email);
    expect(user?.email_confirmed_at, "local stack auto-confirms email").toBeTruthy();

    await page.goto("/auth/email-login");
    await page.getByLabel("البريد الإلكتروني").fill(customer.email);
    await page.getByRole("textbox", { name: "كلمة المرور", exact: true }).fill(LOCAL_CI_PASSWORD);
    await page.getByRole("button", { name: "تسجيل الدخول" }).click();
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByLabel("رقم هاتفك").fill(customer.phone.slice(1));
    await page.getByRole("button", { name: "متابعة" }).click();
    expectNoErrors(errors);
  });

  test("requests password reset email", async ({ page, errors }) => {
    await page.goto("/auth/email-forgot");
    await page.getByLabel("البريد الإلكتروني").fill(customer.email);
    await page.getByRole("button", { name: "إرسال رابط التغيير" }).click();
    await expect(page.getByText("إذا كان هذا البريد مسجلا")).toBeVisible();
    expectNoErrors(errors);
  });
});