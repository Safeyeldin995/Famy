import { test, expect, db, openAs, seed, expectNoErrors } from "./fixtures";
import { LOCAL_CI_CHILD, LOCAL_CI_LANGUAGES, LOCAL_CI_USERS } from "../fixtures.mjs";

/**
 * Languages («لغات», PO 29 Nov 2026): lessons by level for kids and adults, not
 * school curriculum. The seed has one languages tutor who teaches English,
 * beginner, to kids only, online. Matching keeps tutors whose language, level
 * and audience fit; the school maths tutor never shows under languages.
 */

const BOUNDARY = "هذه حصص لغة بالمستويات، وليست مذاكرة لمنهج المدرسة";
const langTutor = LOCAL_CI_USERS.langTutor.fullName;
const mathTutor = LOCAL_CI_USERS.tutor.fullName;

function tutorLink(page: import("@playwright/test").Page, name: string) {
  return page.getByRole("link", { name: new RegExp(name) });
}

async function pickLanguagesEnglishBeginner(page: import("@playwright/test").Page) {
  await page.goto("/online/tutors");
  await page.getByRole("group", { name: "نوع الحصة" }).getByRole("button", { name: "تعلم لغات", exact: true }).click();
  await expect(page.getByText(BOUNDARY).first()).toBeVisible();
  await page.getByRole("group", { name: "اللغة" }).getByRole("button", { name: "إنجليزي" }).click();
  await page.getByRole("group", { name: "المستوى" }).getByRole("button", { name: "مبتدئ" }).click();
}

test.describe.serial("languages: match by language, level and audience, then book online", () => {
  test("a guest picks Languages → English → beginner → kids and sees only the matching tutor", async ({
    page,
    errors,
  }) => {
    await pickLanguagesEnglishBeginner(page);
    const forWhom = page.getByRole("group", { name: "لمن الحصص؟" });
    await forWhom.getByRole("button", { name: "للأطفال" }).click();
    await expect(tutorLink(page, langTutor).first()).toBeVisible();
    await expect(tutorLink(page, mathTutor)).toHaveCount(0);

    // She teaches kids only: nobody for adults.
    await forWhom.getByRole("button", { name: "للكبار" }).click();
    await expect(page.getByText(/لا يوجد مدرس متاح/).first()).toBeVisible();
    await expect(tutorLink(page, langTutor)).toHaveCount(0);

    // And beginner only: nobody for kids at intermediate.
    await forWhom.getByRole("button", { name: "للأطفال" }).click();
    await page.getByRole("group", { name: "المستوى" }).getByRole("button", { name: "متوسط" }).click();
    await expect(page.getByText(/لا يوجد مدرس متاح/).first()).toBeVisible();
    await expect(tutorLink(page, langTutor)).toHaveCount(0);
    expectNoErrors(errors);
  });

  test("the languages track lists her, and her page says it is not school curriculum", async ({
    page,
    errors,
  }) => {
    await page.goto("/online/tutors?track=languages");
    await expect(tutorLink(page, langTutor).first()).toBeVisible();
    await expect(tutorLink(page, mathTutor)).toHaveCount(0);
    await tutorLink(page, langTutor).first().click();
    await expect(page.getByRole("heading", { name: langTutor })).toBeVisible();
    await expect(page.getByText("إنجليزي").first()).toBeVisible();
    await expect(page.getByText(BOUNDARY).first()).toBeVisible();
    expectNoErrors(errors);
  });

  test("a parent books an online English lesson for a child", async ({ browser }) => {
    const { context, page, errors } = await openAs(browser, "customer");
    await page.goto("/online/tutors");
    await page.getByRole("group", { name: "نوع الحصة" }).getByRole("button", { name: "تعلم لغات", exact: true }).click();
    // A signed-in parent picks the child; the child means "kids".
    const learners = page.getByRole("group", { name: "لمن الحجز؟" });
    await learners.getByRole("button", { name: LOCAL_CI_CHILD.firstName }).click();
    await page.getByRole("group", { name: "اللغة" }).getByRole("button", { name: "إنجليزي" }).click();
    await page.getByRole("group", { name: "المستوى" }).getByRole("button", { name: "مبتدئ" }).click();
    await expect(tutorLink(page, mathTutor)).toHaveCount(0);

    // For the parent themself (an adult) she is not a match.
    await learners.getByRole("button", { name: "أنا" }).click();
    await expect(page.getByText(/لا يوجد مدرس متاح/).first()).toBeVisible();
    await learners.getByRole("button", { name: LOCAL_CI_CHILD.firstName }).click();

    await tutorLink(page, langTutor).first().click();
    await expect(page).toHaveURL(/\/online\/tutors\/[0-9a-f-]{36}\/request/);
    await expect(page.getByText(BOUNDARY).first()).toBeVisible();

    const forWhom = page.getByRole("group", { name: "لمن الحجز؟" });
    await forWhom.getByRole("button", { name: LOCAL_CI_CHILD.firstName }).click();
    await expect(forWhom.getByRole("button", { name: LOCAL_CI_CHILD.firstName })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // One language and one level: the form fills them in; the parent picks the length.
    const duration = page.getByRole("button", {
      name: new RegExp(`${LOCAL_CI_LANGUAGES.durationMin} دقيقة`),
    });
    await duration.click();

    const days = page.getByText("اختر اليوم").locator("xpath=..").getByRole("button");
    await days.nth(6).click();
    const times = page.getByText("اختر الموعد").locator("xpath=..").getByRole("button");
    await times.first().click();

    await page.getByRole("button", { name: "اطلب حصة" }).click();
    await expect(page).toHaveURL(/\/online\/lessons\/[0-9a-f-]{36}/);
    const bookingId = page.url().match(/lessons\/([0-9a-f-]{36})/)![1];

    const { data: booking, error } = await db
      .from("bookings")
      .select("status, service_mode, provider_id, family_member_id, teaching_subject_code, service:services(slug)")
      .eq("id", bookingId)
      .single();
    expect(error).toBeNull();
    expect(booking).toMatchObject({
      status: "pending",
      service_mode: "online",
      provider_id: seed.langProviderId,
      family_member_id: seed.childId,
      teaching_subject_code: LOCAL_CI_LANGUAGES.subjectCode,
      service: { slug: LOCAL_CI_LANGUAGES.serviceSlug },
    });
    expectNoErrors(errors);
    await context.close();
  });
});
