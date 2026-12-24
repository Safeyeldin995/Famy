import { test, expect, db, expectNoErrors, setKnownOtp, waitForHydration } from "./fixtures";
import { LOCAL_CI_PASSWORD, generatedTestPhone, TEST_PHONE_PREFIX } from "../fixtures.mjs";

// Unique per run so a re-run against the same stack still signs up fresh.
const runId = Date.now().toString(36);
const student = {
  name: "سارة التجربة",
  email: `student-${runId}@famy-local-ci.test`,
  phone: generatedTestPhone(TEST_PHONE_PREFIX.localCiStudent),
};

test.describe.serial("student email account on /online", () => {
  test("signs up with email (auto-confirmed locally) and completes the phone step", async ({ page, errors }) => {
    await page.goto("/online/signup?returnTo=/online/tutors");
    await expect(page.getByRole("heading", { name: "إنشاء حساب", exact: true })).toBeVisible();
    await waitForHydration(page);
    const nameField = page.getByLabel("الاسم");
    const emailField = page.getByRole("textbox", { name: "البريد الإلكتروني" });
    const passwordField = page.getByRole("textbox", { name: "كلمة المرور", exact: true });
    await nameField.fill(student.name);
    await page.getByTestId("signup-gender-female").click();
    await emailField.fill(student.email);
    await passwordField.fill(LOCAL_CI_PASSWORD);
    await expect(nameField).toHaveValue(student.name);
    await expect(page.getByTestId("signup-gender-female")).toHaveAttribute("aria-checked", "true");
    await expect(emailField).toHaveValue(student.email);
    await expect(passwordField).toHaveValue(LOCAL_CI_PASSWORD);
    const signUp = page.getByRole("button", { name: "إنشاء حساب" });
    await expect(signUp).toBeEnabled();
    await signUp.click();

    // Every account needs a verified mobile: a new student confirms it by SMS code first.
    await expect(page).toHaveURL(/\/online\/complete-profile/);
    await expect(page.getByRole("heading", { name: "أكمل بياناتك" })).toBeVisible();
    await page.getByLabel("رقم هاتفك").fill(student.phone.slice(1));
    await page.getByTestId("contact-phone-send").click();
    await expect(page.getByTestId("contact-phone-verify-code")).toBeVisible();
    const code = await setKnownOtp(`+2${student.phone}`);
    await page.getByTestId("otp-input").fill(code);
    await expect(page).toHaveURL((url) => url.pathname === "/online/tutors");

    const { data: users } = await db.auth.admin.listUsers({ perPage: 200 });
    const user = users.users.find((u) => u.email === student.email);
    expect(user?.email_confirmed_at, "local stack auto-confirms email").toBeTruthy();
    const { data: profile } = await db
      .from("profiles")
      .select("full_name, phone, phone_verified, phone_verified_at")
      .eq("id", user!.id)
      .single();
    expect(profile?.full_name).toBe(student.name);
    expect(profile?.phone).toBe(`2${student.phone}`);
    expect(profile?.phone_verified).toBe(true);
    expect(profile?.phone_verified_at, "verified by the server after the code").toBeTruthy();
    const { data: roles } = await db.from("user_roles").select("role").eq("user_id", user!.id);
    expect(roles?.map((r) => r.role)).toEqual(["customer"]);
    expectNoErrors(errors);
  });

  test("signs in again with email and password", async ({ page, errors }) => {
    await page.goto("/online/login?returnTo=/online/tutors");
    await expect(page.getByRole("heading", { name: "دخول الطلاب وأولياء الأمور" })).toBeVisible();
    await waitForHydration(page);
    // The tab is a real link, so a click before hydration loads ?method=email
    // instead of being dropped. Either way the email tab ends up selected.
    const emailTab = page.getByRole("tab", { name: "البريد الإلكتروني" });
    await emailTab.click();
    await expect(emailTab).toHaveAttribute("aria-selected", "true");
    await page.getByRole("textbox", { name: "البريد الإلكتروني" }).fill(student.email);
    await page.getByRole("textbox", { name: "كلمة المرور", exact: true }).fill(LOCAL_CI_PASSWORD);
    await page.getByRole("button", { name: "تسجيل الدخول" }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/online/tutors");
    const session = await page.evaluate(() =>
      Object.keys(localStorage).some((k) => k.startsWith("sb-") && k.endsWith("-auth-token")),
    );
    expect(session, "a Supabase session is stored").toBe(true);
    expectNoErrors(errors);
  });
});
