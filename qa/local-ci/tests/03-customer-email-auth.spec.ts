import {
  test,
  expect,
  db,
  expectNoErrors,
  ensureLocalCiEmailConfirmed,
  setKnownOtp,
  waitForHydration,
} from "./fixtures";
import { LOCAL_CI_PASSWORD } from "../fixtures.mjs";

const runId = Date.now().toString(36);
const customer = {
  name: "عميل التجربة",
  email: `customer-${runId}@famy-local-ci.test`,
  phone: `0101000${String(Date.now()).slice(-4)}`,
};

test.describe.serial("customer email account on /auth", () => {
  test("signs up with email and completes phone on /auth/phone", async ({ page, errors }) => {
    await page.goto("/auth/signup");
    await expect(page.getByTestId("auth-email-signup-title")).toBeVisible();
    await waitForHydration(page);
    const nameField = page.getByLabel("الاسم");
    const emailField = page.getByLabel("البريد الإلكتروني");
    const passwordField = page.getByRole("textbox", { name: "كلمة المرور", exact: true });
    await nameField.fill(customer.name);
    await page.getByTestId("signup-gender-male").click();
    await emailField.fill(customer.email);
    await passwordField.fill(LOCAL_CI_PASSWORD);
    await expect(nameField).toHaveValue(customer.name);
    await expect(page.getByTestId("signup-gender-male")).toHaveAttribute("aria-checked", "true");
    await expect(emailField).toHaveValue(customer.email);
    await expect(passwordField).toHaveValue(LOCAL_CI_PASSWORD);
    const signUp = page.getByRole("button", { name: "إنشاء حساب" });
    await expect(signUp).toBeEnabled();
    await signUp.click();

    const checkEmail = page.getByRole("heading", { name: "تحقق من بريدك" });
    const phoneSetup = page.getByTestId("auth-phone-setup-title");
    await expect(checkEmail.or(phoneSetup)).toBeVisible();

    const user = await ensureLocalCiEmailConfirmed(customer.email);

    if (!(await phoneSetup.isVisible())) {
      await page.goto("/auth/email-login");
      await waitForHydration(page);
      await page.getByLabel("البريد الإلكتروني").fill(customer.email);
      await page.getByRole("textbox", { name: "كلمة المرور", exact: true }).fill(LOCAL_CI_PASSWORD);
      await page.getByRole("button", { name: "تسجيل الدخول" }).click();
      await expect(page).toHaveURL(/\/auth\/phone$/);
      await expect(phoneSetup).toBeVisible();
    }
    await page.getByLabel("رقم هاتفك").fill(customer.phone.slice(1));
    await page.getByTestId("contact-phone-send").click();
    await expect(page.getByTestId("contact-phone-verify-code")).toBeVisible();
    const code = await setKnownOtp(`+2${customer.phone}`);
    await page.getByTestId("otp-input").fill(code);
    await expect(page).toHaveURL(/\/home$/);

    const { data: profile } = await db
      .from("profiles")
      .select("full_name, phone, phone_verified, phone_verified_at")
      .eq("id", user!.id)
      .single();
    expect(profile?.full_name).toBe(customer.name);
    expect(profile?.phone).toBe(`2${customer.phone}`);
    expect(profile?.phone_verified).toBe(true);
    expect(profile?.phone_verified_at).toBeTruthy();
    expectNoErrors(errors);
  });

  test("requests password reset email", async ({ page, errors }) => {
    await page.goto("/auth/email-forgot");
    await waitForHydration(page);
    await expect(page.getByRole("heading", { name: "تغيير كلمة المرور" })).toBeVisible();
    await page.getByLabel("البريد الإلكتروني").fill(customer.email);
    const sendReset = page.getByRole("button", { name: "إرسال رابط التغيير" });
    await expect(sendReset).toBeEnabled();
    const recover = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url().includes("/auth/v1/recover"),
    );
    await sendReset.click();
    const recoverResponse = await recover;
    expect(recoverResponse.ok()).toBe(true);
    await expect(page.getByTestId("auth-email-forgot-sent")).toBeVisible();
    expectNoErrors(errors);
  });
});