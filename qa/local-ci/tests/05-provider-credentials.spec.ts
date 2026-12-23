import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { test, expect, db, openAs, seed, expectNoErrors } from "./fixtures";
import { LOCAL_CI_PASSWORD, LOCAL_CI_USERS } from "../fixtures.mjs";
import {
  saveCertificate,
  saveEducation,
  uploadCredentialFile,
} from "../../../src/lib/provider/credentials";

/**
 * Provider credentials (PO, 28 Nov): the tutor adds education and a certificate,
 * admin verifies the certificate on the website, and the public tutor profile
 * shows the education and the verified certificate only.
 */

// 1x1 transparent PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test.describe.serial("provider credentials", () => {
  // The provider workspace is the mobile app (the website does not serve /pro), so
  // the tutor's part runs through the tutor's own signed-in session and RLS, with
  // the same shared calls the app makes.
  test("the tutor adds education and a certificate under their own session", async () => {
    const tutor = createClient(
      process.env.LOCAL_SUPABASE_URL!,
      process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
      {
        auth: { autoRefreshToken: false, persistSession: false },
      },
    );
    const signIn = await tutor.auth.signInWithPassword({
      email: LOCAL_CI_USERS.tutor.email,
      password: LOCAL_CI_PASSWORD,
    });
    expect(signIn.error).toBeNull();

    await saveEducation(tutor, seed.providerId, {
      institution: "جامعة عين شمس",
      degree: "بكالوريوس",
      field_of_study: "رياضيات",
      start_year: "2010",
      end_year: "2014",
    });
    const path = await uploadCredentialFile(
      tutor,
      seed.providerId,
      "certificate",
      { body: PNG, name: "tefl.png", type: "image/png", size: PNG.length },
      randomUUID(),
    );
    await saveCertificate(
      tutor,
      seed.providerId,
      { title: "TEFL", issuer: "British Council", issued_year: "2016", hasFile: true },
      { filePath: path },
    );

    const { data } = await db
      .from("provider_certificates")
      .select("status, file_path")
      .eq("provider_id", seed.providerId);
    expect(data).toHaveLength(1);
    expect(data?.[0]?.status).toBe("pending");
    expect(String(data?.[0]?.file_path)).toMatch(new RegExp(`^${seed.providerId}/certificate/`));

    // Another provider's folder is refused by storage policy.
    const foreign = await tutor.storage
      .from("provider-credentials")
      .upload(`${randomUUID()}/certificate/x.png`, PNG, { contentType: "image/png" });
    expect(foreign.error).not.toBeNull();
  });

  test("a guest sees the education but not the unverified certificate", async ({ page }) => {
    await page.goto(`/online/tutors/${seed.providerId}`);
    await expect(page.getByRole("heading", { name: "التعليم" })).toBeVisible();
    await expect(page.getByText("جامعة عين شمس")).toBeVisible();
    await expect(page.getByText("TEFL")).toHaveCount(0);
  });

  test("admin verifies the certificate from the provider page", async ({ browser }) => {
    const { context, page, errors } = await openAs(browser, "admin");
    // Certificates waiting for review have their own tab under «مقدمو الخدمة».
    await page.goto("/admin/providers?queue=pending_certificates");
    await page
      .getByRole("main")
      .getByTestId("admin-row")
      .filter({ hasText: "TEFL", visible: true })
      .first()
      .getByRole("link")
      .click();
    const section = page.getByRole("region", { name: "التعليم والخبرة والشهادات" });
    await expect(section).toBeVisible();
    await section.getByRole("button", { name: "قبول", exact: true }).click();
    await expect(section.getByText("تم التحقق منها").first()).toBeVisible();
    await expect
      .poll(async () => {
        const { data } = await db
          .from("provider_certificates")
          .select("status")
          .eq("provider_id", seed.providerId)
          .single();
        return data?.status;
      })
      .toBe("verified");
    expectNoErrors(errors);
    await context.close();
  });

  test("the public tutor profile shows the verified certificate badge", async ({ page }) => {
    await page.goto(`/online/tutors/${seed.providerId}`);
    await expect(page.getByRole("heading", { name: "الشهادات" })).toBeVisible();
    await expect(page.getByText("TEFL")).toBeVisible();
    await expect(page.getByText("شهادة موثقة")).toBeVisible();
  });
});
