import { createClient } from "@supabase/supabase-js";
import { test, expect, db, openAs, seed } from "./fixtures";
import { LOCAL_CI_PASSWORD, LOCAL_CI_USERS } from "../fixtures.mjs";

/**
 * Launch scope (PO, 28 Nov): Famy launches with babysitting, Quran and music.
 * School tutoring is switched off from one admin switch and everything school
 * related disappears; switching it back on brings it back. The seed turns it on
 * for the earlier journeys, so this file switches it off from the admin page,
 * checks every surface, then switches it back on.
 */

const LESSON_SERVICES = ["quran-lessons", "music-lessons"];

async function setLessonServices(active: boolean) {
  // Production has Quran and music on; the replayed catalog starts with them off.
  const { error } = await db.from("services").update({ is_active: active }).in("slug", LESSON_SERVICES);
  if (error) throw error;
}

async function tutoringActive(): Promise<boolean> {
  const { data, error } = await db.from("categories").select("is_active").eq("slug", "tutoring").single();
  if (error) throw error;
  return Boolean(data?.is_active);
}

async function toggleTutoringFromAdmin(browser: import("@playwright/test").Browser, to: "off" | "on") {
  const { page, context } = await openAs(browser, "admin");
  await page.goto("/admin/settings?tab=booking");
  // Each settings section is a collapsed <details>; open «الفئات».
  await page.locator("summary").filter({ has: page.getByText("الفئات", { exact: true }) }).click();
  // The category row in «الفئات»: its name plus the enable/disable button (other lists
  // on the page also mention «دروس خصوصية», e.g. service names).
  const row = page
    .locator("li")
    .filter({ hasText: "دروس خصوصية" })
    .filter({ has: page.getByRole("button", { name: /^(تعطيل|تفعيل)$/ }) })
    .first();
  await row.getByRole("button", { name: to === "off" ? "تعطيل" : "تفعيل" }).click();
  await page.getByRole("button", { name: "تأكيد", exact: true }).click();
  if (to === "off") await expect(row.getByText("متوقف")).toBeVisible();
  else await expect(row.getByText("متوقف")).toHaveCount(0);
  await expect.poll(tutoringActive).toBe(to === "on");
  await context.close();
}

test.describe.serial("launch scope: school tutoring switched off", () => {
  test.beforeAll(async () => {
    await setLessonServices(true);
  });

  test.afterAll(async () => {
    await setLessonServices(false);
    await db.from("categories").update({ is_active: true }).eq("slug", "tutoring");
  });

  test("admin switches school tutoring off from الإعدادات → الفئات", async ({ browser }) => {
    await toggleTutoringFromAdmin(browser, "off");
  });

  test("the landing page shows the live doors and never promises school tutoring", async ({ page }) => {
    await page.goto("/");
    for (const door of ["quran", "music", "languages", "babysitting"]) {
      await expect(page.getByTestId(`landing-door-${door}`)).toBeVisible();
    }
    await expect(page.getByTestId("landing-door-tutoring")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("مدرسين خصوصيين");
    await expect(page.locator("body")).not.toContainText("مدرس خصوصي");
  });

  test("an old school-system link says the service is not available", async ({ browser }) => {
    const { page, context } = await openAs(browser, "customer");
    await page.goto("/online/tutors?curriculum=british");
    await expect(page.getByTestId("tutoring-unavailable")).toContainText("هذه الخدمة غير متاحة الآن");
    await context.close();
  });

  test("Quran and languages never ask for a school system or grade", async ({ browser }) => {
    const { page, context } = await openAs(browser, "customer");
    await page.goto("/online/tutors");
    const services = page.getByRole("group", { name: "نوع الحصة" });
    // Online offers Quran and languages; music is at home only (29 Nov 2026).
    await expect(services.getByRole("button")).toHaveCount(2);
    await expect(services.getByRole("button", { name: /موسيقى/ })).toHaveCount(0);
    for (const [service, step] of [
      [/قرآن/, "المادة"],
      [/لغات/, "اللغة"],
    ] as const) {
      await services.getByRole("button", { name: service }).click();
      await expect(page.getByRole("group", { name: step })).toBeVisible();
      await expect(page.getByText("نظام التعليم", { exact: true })).toHaveCount(0);
      await expect(page.getByText("السنة الدراسية", { exact: true })).toHaveCount(0);
    }
    // Only «الكل» and the Quran and languages tracks: no school systems to filter by.
    const filters = page.getByRole("group", { name: "اختر المنهج" });
    await expect(filters.getByRole("button")).toHaveCount(3);

    await page.goto("/online/students");
    await expect(page.getByRole("button", { name: "أضف طفلا" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^عدل/ })).toHaveCount(0);
    await page.getByRole("button", { name: "أضف طفلا" }).click();
    await expect(page.getByText("بيانات المدرسة")).toHaveCount(0);
    await context.close();
  });

  test("no one can apply for a school-tutor service while it is off", async () => {
    const { data: service, error } = await db
      .from("services")
      .select("id, slug, category:categories!inner(slug)")
      .eq("category.slug", "tutoring")
      .neq("slug", "school-subject-tutoring")
      .limit(1)
      .single();
    expect(error).toBeNull();

    const tutor = createClient(process.env.LOCAL_SUPABASE_URL!, process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const signIn = await tutor.auth.signInWithPassword({
      email: LOCAL_CI_USERS.tutor.email,
      password: LOCAL_CI_PASSWORD,
    });
    expect(signIn.error).toBeNull();
    const request = await tutor.rpc("provider_request_service", {
      p_service_id: service!.id,
      p_payload: {},
    });
    expect(request.error).not.toBeNull();

    // The apply and add-service pickers read the same catalog: nothing school-related is live.
    const { data: offered } = await tutor
      .from("services")
      .select("slug, category:categories!inner(slug, is_active)")
      .eq("is_active", true)
      .eq("category.is_active", true);
    expect((offered ?? []).some((row) => (row.category as { slug?: string } | null)?.slug === "tutoring")).toBe(false);
  });

  test("tutor cards and profiles show no school subjects, prices or durations (#602)", async () => {
    const url = process.env.LOCAL_SUPABASE_URL!;
    const key = process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!;
    const guest = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const guestCaps = await guest
      .from("provider_teaching_capabilities")
      .select("id")
      .eq("provider_id", seed.providerId);
    expect(guestCaps.error).toBeNull();
    expect(guestCaps.data ?? []).toHaveLength(0);

    const customer = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const signIn = await customer.auth.signInWithPassword({
      email: LOCAL_CI_USERS.customer.email,
      password: LOCAL_CI_PASSWORD,
    });
    expect(signIn.error).toBeNull();
    const customerCaps = await customer
      .from("provider_teaching_capabilities")
      .select("id")
      .eq("provider_id", seed.providerId);
    expect(customerCaps.error).toBeNull();
    expect(customerCaps.data ?? []).toHaveLength(0);

    // The tutor still sees their own capabilities, so nothing is lost.
    const { count } = await db
      .from("provider_teaching_capabilities")
      .select("id", { count: "exact", head: true })
      .eq("provider_id", seed.providerId);
    expect(count ?? 0).toBeGreaterThan(0);
  });

  test("switching it back on brings the school-tutor door back", async ({ browser, page }) => {
    await toggleTutoringFromAdmin(browser, "on");
    await page.goto("/");
    await expect(page.getByTestId("landing-door-tutoring")).toBeVisible();
  });
});
