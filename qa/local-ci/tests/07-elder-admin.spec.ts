import { test, expect, db, seed, storageStateFor, expectNoErrors } from "./fixtures";

test.use({ storageState: storageStateFor("admin") });

test("admin nurse verification queue shows pending nursing documents", async ({ page, errors }) => {
  const providerId = seed.providerId;
  const path = `${providerId}/emulator-nursing-syndicate.jpg`;
  const { error: insErr } = await db.from("provider_documents").insert({
    provider_id: providerId,
    type: "nursing_syndicate_card",
    status: "pending",
    storage_path: path,
  });
  expect(insErr).toBeNull();

  try {
    await page.goto("/admin/providers");
    await page.getByTestId("admin-provider-alerts").getByRole("button").click();
    const queue = page.getByTestId("admin-nursing-doc-queue");
    await expect(queue).toBeVisible();
    await expect(queue.getByText(/كارنيه نقابة التمريض/)).toBeVisible();
    expectNoErrors(errors);
  } finally {
    await db.from("provider_documents").delete().eq("storage_path", path);
  }
});