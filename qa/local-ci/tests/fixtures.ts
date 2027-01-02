import { test as base, expect, type Browser, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import { loadLocalCiEnv, supabaseAuthStorageKey } from "../env.mjs";
import { LOCAL_CI_STATE_DIR } from "../fixtures.mjs";
import type { Session } from "@supabase/supabase-js";
import { stubExternalNetwork } from "../stub-network";
import { captureErrors } from "../../tests/helpers";

loadLocalCiEnv();

export type Role = "anon" | "customer" | "parentNoDob" | "tutor" | "admin";

export type SeedReport = {
  users: { admin: string; customer: string; tutor: string; parentNoDob: string; langTutor: string };
  providerId: string;
  /** The languages tutor (English, beginner, kids, online). */
  langProviderId: string;
  serviceId: string;
  childId: string;
  bookings: Record<
    "upcoming_paid" | "held_review" | "completed_lesson" | "held_cancel",
    { bookingId: string; paymentId: string }
  >;
  walletBalance: number;
};

export const seed: SeedReport = JSON.parse(
  fs.readFileSync(path.resolve(LOCAL_CI_STATE_DIR, "seed.json"), "utf8"),
);

export function storageStateFor(role: Role) {
  return path.resolve(LOCAL_CI_STATE_DIR, `${role}.json`);
}

/** Supabase client using a seeded Playwright storage session (admin includes aal2 from global setup). */
export function authenticatedClient(role: Role): SupabaseClient {
  const state = JSON.parse(fs.readFileSync(storageStateFor(role), "utf8")) as {
    origins: { localStorage?: { name: string; value: string }[] }[];
  };
  const authKey = supabaseAuthStorageKey(process.env.LOCAL_SUPABASE_URL!);
  const authItem = state.origins
    .flatMap((origin) => origin.localStorage ?? [])
    .find((item) => item.name === authKey);
  if (!authItem) {
    throw new Error(`No Supabase session for ${role} (${storageStateFor(role)}).`);
  }
  const session = JSON.parse(authItem.value) as Session;
  return createClient(
    process.env.LOCAL_SUPABASE_URL!,
    process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${session.access_token}` } },
    },
  );
}

/** Service-role client on the local stack, for setup checks and DB assertions only. */
export const db: SupabaseClient = createClient(
  process.env.LOCAL_SUPABASE_URL!,
  process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

export async function walletBalance(customerId: string): Promise<number> {
  const { data, error } = await db
    .from("customer_wallet_entries")
    .select("direction, amount")
    .eq("customer_id", customerId);
  if (error) throw error;
  return (data ?? []).reduce(
    (sum, row) => sum + (row.direction === "credit" ? 1 : -1) * Number(row.amount),
    0,
  );
}

/**
 * The local stack sends OTPs through the mock provider, which never returns the
 * code. After the app asked for a code, replace the stored hash with a known code
 * so the test can type it, the way a person types the SMS they received.
 */
/** Wait for an auth user created by signup, then confirm email when the local stack requires it. */
export async function ensureLocalCiEmailConfirmed(email: string) {
  const normalized = email.trim().toLowerCase();
  const deadline = Date.now() + 15_000;
  for (;;) {
    const { data, error } = await db.auth.admin.listUsers({ perPage: 200 });
    if (error) throw error;
    const user = data.users.find((u) => u.email === normalized);
    if (user) {
      if (user.email_confirmed_at) return user;
      const { error: confirmError } = await db.auth.admin.updateUserById(user.id, {
        email_confirm: true,
      });
      if (confirmError) throw confirmError;
      return user;
    }
    if (Date.now() > deadline) throw new Error(`no auth user for ${normalized}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export async function setKnownOtp(phoneE164: string, code = "246810", purpose = "LOGIN") {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const { data, error } = await db
      .from("otp_verifications")
      .select("id")
      .in("phone", [phoneE164, phoneE164.replace(/^\+/, "")])
      .eq("purpose", purpose)
      .is("used_at", null)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw error;
    const id = data?.[0]?.id;
    if (id) {
      const hash = (await bcrypt.hash(code, 4)).replace(/^\$2[by]\$/, () => "$2a$");
      const { error: updateError } = await db
        .from("otp_verifications")
        .update({ otp_hash: hash, attempts: 0 })
        .eq("id", id);
      if (updateError) throw updateError;
      return code;
    }
    if (Date.now() > deadline) throw new Error(`no OTP row for ${phoneE164}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** A page signed in as `role`, with external hosts stubbed and errors captured. */
export async function openAs(browser: Browser, role: Role) {
  const context = await browser.newContext({ storageState: storageStateFor(role) });
  const stubbedHosts = new Set<string>();
  await stubExternalNetwork(context, stubbedHosts);
  const page = await context.newPage();
  const errors = captureErrors(page);
  return { context, page, errors, stubbedHosts };
}

/**
 * Wait until React has hydrated the page (the root component sets
 * `data-hydrated` on <html>). Server-rendered forms accept typing before that,
 * but a click on a hydration-only control is dropped, so forms are filled after.
 */
export async function waitForHydration(page: Page) {
  await expect(page.locator("html[data-hydrated='true']")).toBeAttached({ timeout: 30_000 });
}

export function expectNoErrors(errors: ReturnType<typeof captureErrors>) {
  const { console: consoleErrors, network } = errors.readErrors();
  expect.soft(network, "no failed requests").toEqual([]);
  expect(consoleErrors, "no console errors").toEqual([]);
}

type Fixtures = { errors: ReturnType<typeof captureErrors>; stubbedHosts: Set<string> };

/** Default `page` is anonymous (or the role set with test.use({ storageState })). */
export const test = base.extend<Fixtures>({
  stubbedHosts: async ({}, use) => {
    await use(new Set<string>());
  },
  context: async ({ context, stubbedHosts }, use) => {
    await stubExternalNetwork(context, stubbedHosts);
    await use(context);
  },
  errors: async ({ page }, use) => {
    await use(captureErrors(page));
  },
});

export { expect };
export type { Page };
