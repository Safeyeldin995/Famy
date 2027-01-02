import { test, expect, openAs } from "./fixtures";
import { LOCAL_CI_TUTORING, LOCAL_CI_USERS } from "../fixtures.mjs";

/**
 * Issue #1093: online tutor surfaces show the online session price (300), not at-home (400).
 */
test("online tutor directory and request form show online price", async ({ browser }) => {
  const { context, page } = await openAs(browser, "customer");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/online/tutors");
  const tutorLink = page.getByRole("link", { name: new RegExp(LOCAL_CI_USERS.tutor.fullName) }).first();
  await expect(tutorLink).toContainText(String(LOCAL_CI_TUTORING.onlinePrice));
  await expect(tutorLink).not.toContainText(String(LOCAL_CI_TUTORING.inPersonPrice));
  await tutorLink.click();
  await expect(page.getByText(String(LOCAL_CI_TUTORING.onlinePrice)).first()).toBeVisible();
  await page.getByRole("link", { name: /^احجز مع / }).first().click();
  await expect(page).toHaveURL(/\/request/);
  const priceChip = page.getByRole("button", {
    name: new RegExp(`${LOCAL_CI_TUTORING.durationMin} دقيقة.*${LOCAL_CI_TUTORING.onlinePrice}`),
  });
  await expect(priceChip).toBeVisible();
  await context.close();
});