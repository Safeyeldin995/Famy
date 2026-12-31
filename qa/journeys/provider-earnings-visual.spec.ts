/**
 * Provider earnings, home and wallet panel at 390px (Arabic), using emulator seed
 * earnings_visual fixtures on the Quran tutor (one provider, every slice).
 */
import fs from "node:fs";
import path from "node:path";
import type { Browser } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { supabaseAuthStorageKey } from "../local-ci/env.mjs";
import { LOCAL_CI_EMULATOR_USERS, LOCAL_CI_PASSWORD } from "../local-ci/fixtures.mjs";
import { storageStateFor, seed } from "../local-ci/tests/fixtures";
import { test, expect, waitForHydration, SCREENSHOT_DIR } from "./fixtures";
import { money } from "./payments-helpers";
import { settle, withLanguage } from "./visual-sweep";

const WIDTH = 390;
const HEIGHT = 844;

const seeded = seed as typeof seed & {
  emulator: {
    providers: { quran: string };
    earnings_visual: {
      captured: { net: number; bookingValue: number };
      upcoming: { net: number; bookingValue: number };
      mtd: { net: number };
      last7: { net: number };
      completedCount: number;
    };
  };
};

async function signIn(email: string) {
  const client = createClient(
    process.env.LOCAL_SUPABASE_URL!,
    process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data, error } = await client.auth.signInWithPassword({ email, password: LOCAL_CI_PASSWORD });
  if (error || !data.session) throw new Error(`sign-in ${email}: ${error?.message}`);
  return { client, session: data.session };
}

async function openPro(browser: Browser, lang: "ar" | "en") {
  const { session } = await signIn(LOCAL_CI_EMULATOR_USERS.quranTutor.email);
  const state = withLanguage(JSON.parse(fs.readFileSync(storageStateFor("anon"), "utf8")), lang);
  state.origins[0].localStorage.push({
    name: supabaseAuthStorageKey(process.env.LOCAL_SUPABASE_URL!),
    value: JSON.stringify(session),
  });
  const context = await browser.newContext({
    storageState: state,
    viewport: { width: WIDTH, height: HEIGHT },
  });
  const page = await context.newPage();
  return { context, page };
}

const shot = async (page: import("@playwright/test").Page, name: string) => {
  const dir = path.join(SCREENSHOT_DIR, "provider-earnings-visual", "ar-390");
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
};

test.describe("provider earnings visual (390 ar)", () => {
  test.beforeAll(() => {
    if (!seeded.emulator?.earnings_visual?.captured) {
      throw new Error("emulator earnings_visual summary missing — rerun emulator-seed.mjs");
    }
  });

  test("earnings page, home and wallet panel", async ({ browser }) => {
    const ev = seeded.emulator.earnings_visual;
    const { page, context } = await openPro(browser, "ar");

    await page.goto("/pro/earnings");
    await settle(page);

    await expect(page.getByRole("heading", { level: 1, name: "الأرباح" })).toBeVisible();
    await expect(page.getByText(money(Math.round(ev.captured.net)))).toBeVisible();
    await expect(page.getByText(money(Math.round(ev.upcoming.net || ev.upcoming.bookingValue)))).toBeVisible();
    await expect(page.getByText("رسوم إلغاء")).toBeVisible();
    await expect(page.getByText("قيد المراجعة")).toBeVisible();

    await shot(page, "earnings");

    await page.goto("/pro");
    await settle(page, { main: true });
    await shot(page, "home");

    await page.goto("/pro/earnings");
    await waitForHydration(page);
    const walletHeading = page.getByRole("heading", { name: /محفظتك|المحفظة/ });
    await expect(walletHeading).toBeVisible({ timeout: 60_000 });
    await shot(page, "wallet-panel");

    await context.close();
  });
});