#!/usr/bin/env node
/**
 * Emulator runs only (mobile-maestro.yml, backend ci-local), after seed.mjs.
 *
 * The app signs in with phone + password, which Supabase sees as the
 * phone-alias email (src/lib/auth/authEmail.ts). The seeded web identities use
 * readable emails instead, so this gives the seeded customer and tutor the
 * alias email their phone maps to. It runs only against the throwaway loopback
 * stack (loadLocalCiEnv refuses anything else) and never after the browser
 * journeys, which sign in with the readable emails.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { loadLocalCiEnv } from "./env.mjs";
import { LOCAL_CI_EMULATOR_USERS, LOCAL_CI_STATE_DIR, LOCAL_CI_USERS } from "./fixtures.mjs";

loadLocalCiEnv();

const seed = JSON.parse(fs.readFileSync(path.resolve(LOCAL_CI_STATE_DIR, "seed.json"), "utf8"));
const admin = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

/** 01000000101 → phone-201000000101@famio.local (same rule as authEmailForPhone). */
export function aliasEmailForLocalPhone(localPhone) {
  const digits = String(localPhone).replace(/\D/g, "").replace(/^0/, "");
  return `phone-20${digits}@famio.local`;
}

for (const key of ["customer", "tutor"]) {
  const userId = seed.users?.[key];
  const phone = LOCAL_CI_USERS[key]?.phone;
  if (!userId || !phone) throw new Error(`[emulator] seed has no ${key} user`);
  const { error } = await admin.auth.admin.updateUserById(userId, {
    email: aliasEmailForLocalPhone(phone),
    email_confirm: true,
  });
  if (error) throw new Error(`[emulator] could not set the ${key} sign-in alias: ${error.message}`);
}

// The seeded applicant (26-provider-apply) signs in the same way. emulator-seed.mjs creates it first.
{
  const spec = LOCAL_CI_EMULATOR_USERS.applicant;
  const { data, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw new Error(`[emulator] could not list users: ${listError.message}`);
  const applicant = data.users.find((u) => u.email === spec.email);
  if (!applicant) throw new Error("[emulator] the applicant user is missing; run emulator-seed.mjs first");
  const { error } = await admin.auth.admin.updateUserById(applicant.id, {
    email: aliasEmailForLocalPhone(spec.phone),
    email_confirm: true,
  });
  if (error) throw new Error(`[emulator] could not set the applicant sign-in alias: ${error.message}`);
}

console.log("[emulator] customer, tutor and applicant can sign in with phone + password");
