/**
 * Journey (a): a new provider applies through the real wizard at /pro/apply,
 * uploads the required documents and submits, then sees the under-review home.
 *
 * The wizard asks for ONE work type per application (src/lib/provider/applyWorkType.ts),
 * so the in-home service is applied for here through the UI; the mixed
 * in-home + teaching-group application is covered in journey (b).
 */
import { test, expect, db, newProviderAccount, openAsProvider, providerIdFor, snap, applyViaWizard } from "./fixtures";

test("a. provider signs up, applies for an in-home service, uploads documents and submits", async ({ browser }) => {
  test.setTimeout(180_000);
  const account = await newProviderAccount("a");
  const { context, page } = await openAsProvider(browser, account);

  await applyViaWizard(page, account.fullName);

  // What the provider sees: the under-review home (also awaited inside the helper).
  await expect(page.getByText(/نراجع طلبك|قيد المراجعة/).first()).toBeVisible({ timeout: 30_000 });
  await snap(page, "a-submitted-under-review");

  const providerId = await providerIdFor(account.userId);
  const { data } = await db.from("providers").select("onboarding_status").eq("id", providerId).single();
  expect(data?.onboarding_status).toMatch(/SUBMITTED|UNDER_REVIEW/);
  const { data: rows } = await db.from("provider_services").select("status, service:services(slug)").eq("provider_id", providerId);
  expect((rows ?? []).map((r: any) => r.service?.slug)).toEqual(["hourly-babysitting"]);
  await context.close();
});
