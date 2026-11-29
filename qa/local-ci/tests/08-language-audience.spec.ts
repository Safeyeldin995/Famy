import { test, expect, db, openAs, seed, expectNoErrors } from "./fixtures";

/**
 * #632: «بتدرس لمين؟» (أطفال / كبار / الاتنين) is a required choice when a tutor
 * adds a language — nothing is chosen for them. A language still on the old
 * silent default shows «حدد بتدرس لمين» in «كمل ملفك» until the tutor chooses;
 * the data is never changed for them.
 */

type Ids = { service: string; english: string; french: string; na: string; beginner: string };

async function languageIds(): Promise<Ids> {
  const one = async (table: string, column: string, value: string) => {
    const { data, error } = await db.from(table).select("id").eq(column, value).single();
    if (error) throw error;
    return (data as { id: string }).id;
  };
  return {
    service: await one("services", "slug", "language-learning"),
    english: await one("teaching_subjects", "code", "lang_english"),
    french: await one("teaching_subjects", "code", "lang_french"),
    na: await one("teaching_curricula", "code", "na"),
    beginner: await one("teaching_levels", "code", "skill_beginner"),
  };
}

async function tutorProviderId(): Promise<string> {
  const { data, error } = await db
    .from("providers")
    .select("id")
    .eq("profile_id", seed.users.tutor)
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

async function tutorLanguageRows(providerId: string, serviceId: string) {
  const { data, error } = await db
    .from("provider_teaching_capabilities")
    .select("subject_id, session_price, learner_audience, learner_audience_confirmed")
    .eq("provider_id", providerId)
    .eq("service_id", serviceId);
  if (error) throw error;
  return (data ?? []) as {
    subject_id: string;
    session_price: number;
    learner_audience: string;
    learner_audience_confirmed: boolean;
  }[];
}

test.describe.serial("#632: «بتدرس لمين؟» is required for a language", () => {
  let ids: Ids;
  let providerId: string;

  test.beforeAll(async () => {
    ids = await languageIds();
    providerId = await tutorProviderId();
  });

  test("adding a language asks «بتدرس لمين؟» with nothing chosen, and won't add it without a choice", async ({
    browser,
  }) => {
    const { context, page, errors } = await openAs(browser, "tutor");
    await page.goto(`/pro/request-service/${ids.service}`);

    await page.getByRole("group", { name: "المادة" }).getByRole("button", { name: "إنجليزي" }).click();
    const audience = page.getByRole("group", { name: "بتدرس لمين؟" });
    await expect(audience).toBeVisible();
    await expect(audience.getByRole("button", { pressed: true })).toHaveCount(0);
    await expect(audience.getByText("حدد بتدرس لمين")).toBeVisible();

    await page.getByRole("button", { name: "مبتدئ", exact: true }).click();
    await page.getByRole("button", { name: "أضف مادة ومراحل" }).click();
    await expect(page.getByText("اختار بتدرس لمين").first()).toBeVisible();
    await expect(page.getByText(/1 مرحلة/)).toHaveCount(0);

    await audience.getByRole("button", { name: "كبار", exact: true }).click();
    await expect(audience.getByRole("button", { name: "كبار", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "أضف مادة ومراحل" }).click();
    await expect(page.getByText(/1 مرحلة/)).toBeVisible();

    await page.getByRole("button", { name: "إرسال الطلب" }).click();
    await expect(page.getByText("اتبعت الطلب للمراجعة").first()).toBeVisible();

    const rows = await tutorLanguageRows(providerId, ids.service);
    expect(rows).toEqual([
      expect.objectContaining({
        subject_id: ids.english,
        learner_audience: "adults",
        learner_audience_confirmed: true,
      }),
    ]);
    expectNoErrors(errors);
    await context.close();
  });

  test("a language on the silent default shows «حدد بتدرس لمين» in «كمل ملفك» until the tutor chooses", async ({
    browser,
  }) => {
    // A row from before #632: the database default «all», nobody chose it.
    const [english] = await tutorLanguageRows(providerId, ids.service);
    const { error } = await db.from("provider_teaching_capabilities").insert({
      provider_id: providerId,
      service_id: ids.service,
      subject_id: ids.french,
      curriculum_id: ids.na,
      level_id: ids.beginner,
      session_duration_min: 60,
      session_price: english!.session_price,
      status: "pending",
    });
    expect(error).toBeNull();

    const { context, page, errors } = await openAs(browser, "tutor");
    await page.goto("/pro");
    const flag = page.getByRole("link", { name: /حدد بتدرس لمين/ });
    await expect(flag).toBeVisible();
    await flag.click();
    await expect(page).toHaveURL(/\/pro\/setup\/subjects/);

    await page.getByRole("button", { name: /تعلم لغات/ }).first().click();
    const french = page.locator("li", { hasText: "فرنساوي" });
    const audience = french.getByRole("group", { name: "بتدرس لمين؟" });
    await expect(audience.getByText("حدد بتدرس لمين")).toBeVisible();
    await expect(audience.getByRole("button", { pressed: true })).toHaveCount(0);

    // The data wasn't changed for the tutor.
    let rows = await tutorLanguageRows(providerId, ids.service);
    expect(rows.find((r) => r.subject_id === ids.french)).toMatchObject({
      learner_audience: "all",
      learner_audience_confirmed: false,
    });

    await audience.getByRole("button", { name: "الاتنين", exact: true }).click();
    await expect(page.getByText("اتحفظ").first()).toBeVisible();
    rows = await tutorLanguageRows(providerId, ids.service);
    expect(rows.find((r) => r.subject_id === ids.french)).toMatchObject({
      learner_audience: "all",
      learner_audience_confirmed: true,
    });

    await page.goto("/pro");
    await expect(page.getByRole("link", { name: /حدد بتدرس لمين/ })).toHaveCount(0);
    expectNoErrors(errors);
    await context.close();
  });
});
