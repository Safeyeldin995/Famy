#!/usr/bin/env node
/**
 * Emulator runs only (mobile-maestro.yml, backend ci-local), after seed.mjs and
 * before emulator-auth-aliases.mjs. CI also runs it once after the web
 * journeys (e2e-local) so a broken fixture fails a pull request, not the next
 * emulator run.
 *
 * Adds the data the Android journeys need to assert real behaviour:
 *   - an enabled service area (Sheikh Zayed) with a zone, and the customer's
 *     default address inside it,
 *   - one approved provider per door: a محفظة (Quran, online + at home), a
 *     music teacher (at home only) and a sitter (age groups, extra-child
 *     price, max children, special-needs experience),
 *   - two young children for the customer,
 *   - a paid online Quran lesson starting in a few minutes (pre-join room),
 *     a confirmed online lesson still waiting for payment (checkout and
 *     InstaPay), and a new request waiting for the tutor's answer,
 *   - a review and a payout method for the tutor.
 *
 * Runs only against the throwaway loopback stack (loadLocalCiEnv refuses
 * anything else). Prints ids only, never keys.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { loadLocalCiEnv } from "./env.mjs";
import {
  LOCAL_CI_EMULATOR_AREA,
  LOCAL_CI_EMULATOR_CHILDREN,
  LOCAL_CI_EMULATOR_ELDER,
  LOCAL_CI_EMULATOR_PRICES,
  LOCAL_CI_EMULATOR_USERS,
  LOCAL_CI_PASSWORD,
  LOCAL_CI_STATE_DIR,
  LOCAL_CI_USERS,
} from "./fixtures.mjs";

loadLocalCiEnv();

const seedPath = path.resolve(LOCAL_CI_STATE_DIR, "seed.json");
const seed = JSON.parse(fs.readFileSync(seedPath, "utf8"));
const admin = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function ensureUser(key) {
  const spec = LOCAL_CI_EMULATOR_USERS[key];
  const { data, error } = await admin.auth.admin.createUser({
    email: spec.email,
    password: LOCAL_CI_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: spec.fullName, signup_role: spec.signupRole },
  });
  if (error) throw new Error(`[emulator-seed] could not create the ${key} user: ${error.message}`);
  return data.user.id;
}

const ids = {
  quranTutor: await ensureUser("quranTutor"),
  musicTutor: await ensureUser("musicTutor"),
  sitter: await ensureUser("sitter"),
  nurse: await ensureUser("nurse"),
  applicant: await ensureUser("applicant"),
};

const [childA, childB] = LOCAL_CI_EMULATOR_CHILDREN;
const prices = LOCAL_CI_EMULATOR_PRICES;
const vars = {
  admin_id: seed.users.admin,
  customer_id: seed.users.customer,
  tutor_id: seed.users.tutor,
  quran_id: ids.quranTutor,
  music_id: ids.musicTutor,
  sitter_id: ids.sitter,
  nurse_id: ids.nurse,
  applicant_id: ids.applicant,
  quran_phone: LOCAL_CI_EMULATOR_USERS.quranTutor.phone,
  music_phone: LOCAL_CI_EMULATOR_USERS.musicTutor.phone,
  sitter_phone: LOCAL_CI_EMULATOR_USERS.sitter.phone,
  nurse_phone: LOCAL_CI_EMULATOR_USERS.nurse.phone,
  applicant_phone: LOCAL_CI_EMULATOR_USERS.applicant.phone,
  tutor_phone: LOCAL_CI_USERS.tutor.phone,
  child_a_name: childA.fullName,
  child_a_rel: childA.relationship,
  child_a_dob: childA.dateOfBirth,
  child_b_name: childB.fullName,
  child_b_rel: childB.relationship,
  child_b_dob: childB.dateOfBirth,
  area_en: LOCAL_CI_EMULATOR_AREA.nameEn,
  area_ar: LOCAL_CI_EMULATOR_AREA.nameAr,
  area_lat: LOCAL_CI_EMULATOR_AREA.lat,
  area_lng: LOCAL_CI_EMULATOR_AREA.lng,
  quran_price: prices.quranInPerson,
  quran_online_price: prices.quranOnline,
  music_price: prices.musicInPerson,
  sitter_hourly: prices.sitterHourly,
  sitter_extra: prices.sitterExtraChild,
  sitter_max: prices.sitterMaxChildren,
  nurse_hourly: prices.nurseHourly,
  elder_name: LOCAL_CI_EMULATOR_ELDER.fullName,
  elder_rel: LOCAL_CI_EMULATOR_ELDER.relationship,
  elder_dob: LOCAL_CI_EMULATOR_ELDER.dateOfBirth,
};

const args = ["--no-psqlrc", "-X", "-q", process.env.LOCAL_DB_URL, "-f", path.resolve("qa/local-ci/emulator-seed.sql")];
for (const [key, value] of Object.entries(vars)) args.push("-v", `${key}=${value}`);
const out = execFileSync("psql", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const report = JSON.parse(out.trim().split("\n").filter(Boolean).pop() ?? "{}");

fs.writeFileSync(
  seedPath,
  JSON.stringify({ ...seed, emulatorUsers: ids, emulator: report }, null, 2),
  { mode: 0o600 },
);

console.log(
  `[emulator-seed] providers=${Object.keys(report.providers ?? {}).length} bookings=${Object.keys(report.bookings ?? {}).length} children=${report.children ?? 0} quran_now=${JSON.stringify(report.quran_now ?? null)}`,
);
