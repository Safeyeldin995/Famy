import { test, expect, db, openAs, seed, expectNoErrors } from "./fixtures";

/**
 * «ضيف ابن» on a small phone (360×740, text at 130%): the parent reaches the age,
 * picks it in one tap, a tap outside does not close the sheet once something is
 * typed, a missing field keeps the sheet open with everything typed, and saving
 * adds the child with an estimated birth date.
 */
test("parent adds a child from a small phone without losing anything", async ({ browser }) => {
  const childName = `تجربة ${Date.now().toString(36)}`;
  const { context, page, errors } = await openAs(browser, "parentNoDob");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addStyleTag({ content: "html { font-size: 130% !important; }" });

  await page.goto("/online/students");
  await page.getByRole("button", { name: /ضيف ابن/ }).first().click();
  const body = page.getByTestId("add-child-sheet-body");
  await expect(body).toBeVisible();

  await body.getByPlaceholder("اكتب الاسم بالكامل").fill(childName);
  await body.getByRole("button", { name: "الابنة" }).click();

  // Saving with no age keeps the sheet open, keeps the name, and says what is missing.
  await body.getByTestId("family-member-save").click();
  await expect(body.getByText("في خانات ناقصة، كملها وبعدين احفظ")).toBeVisible();
  await expect(body.getByPlaceholder("اكتب الاسم بالكامل")).toHaveValue(childName);

  // A tap outside the sheet does not close it while something is typed.
  await page.mouse.click(180, 20);
  await expect(body).toBeVisible();

  // The age is reachable by scrolling inside the sheet and picked in one tap.
  const age = body.getByTestId("member-age-6");
  await age.scrollIntoViewIfNeeded();
  await age.click();
  await expect(age).toHaveAttribute("aria-checked", "true");

  await body.getByTestId("family-member-save").click();
  await expect(body).toBeHidden();

  const { data: rows, error } = await db
    .from("family_members")
    .select("full_name, relationship, date_of_birth, date_of_birth_is_estimated")
    .eq("customer_id", seed.users.parentNoDob)
    .eq("full_name", childName);
  expect(error).toBeNull();
  expect(rows).toHaveLength(1);
  expect(rows![0].relationship).toBe("daughter");
  expect(rows![0].date_of_birth_is_estimated).toBe(true);
  expect(rows![0].date_of_birth).toMatch(/^\d{4}-\d{2}-01$/);

  expectNoErrors(errors);
  await context.close();
});
