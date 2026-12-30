/**
 * Provider earnings, home and wallet panel at 390px (Arabic), using local seed data.
 * Screenshots land under qa/report/journeys-screens/provider-earnings-visual/.
 */
import path from "node:path";
import { test, expect, SCREENSHOT_DIR } from "./fixtures";
import { storageStateFor } from "../local-ci/tests/fixtures";
import { LOCAL_CI_USERS, LOCAL_CI_PASSWORD } from "../local-ci/fixtures.mjs";
import { withLanguage } from "./visual-sweep";
import { waitForHydration } from "./fixtures";
import { createClient } from "@supabase/supabase-js";

const WIDTH = 390;
const HEIGHT = 844;

async function openPro(page: import("@playwright/test").Page, lang: "ar" | "en") {
  const client = createClient(
    process.env.LOCAL_SUPABASE_URL!,
    process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data, error } = await client.auth.signInWithPassword({
    email: LOCAL_CI_USERS.sitter,
    password: LOCAL_CI_PASSWORD,
  });
  if (error || !data.session) throw new Error(`sitter sign-in: ${error?.message}`);
  const state = withLanguage(storageStateFor(data.session), lang);
  await page.context().addCookies(state.cookies);
  for (const origin of state.origins) {
    await page.goto(origin.origin);
    await page.evaluate((items) => {
      for (const i of items) localStorage.setItem(i.name, i.value);
    }, origin.localStorage);
  }
}

const shot = async (page: import("@playwright/test").Page, name: string) => {
  const dir = path.join(SCREENSHOT_DIR, "provider-earnings-visual", "ar-390");
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
};

test.describe("provider earnings visual (390 ar)", () => {
  test.use({ viewport: { width: WIDTH, height: HEIGHT } });

  test("earnings page, home and wallet panel", async ({ page }) => {
    await openPro(page, "ar");
    await page.goto("/pro/earnings");
    await waitForHydration(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
    await shot(page, "earnings");

    await page.goto("/pro");
    await waitForHydration(page);
    await shot(page, "home");

    await page.goto("/pro/earnings");
    await waitForHydration(page);
    await expect(page.getByText(/محفظتك|wallet/i).first()).toBeVisible({ timeout: 60_000 });
    await shot(page, "wallet-panel");
  });
});