#!/usr/bin/env node
/**
 * First bookable 60-minute online slot for the seeded Quran tutor, in UTC ISO (Cairo day bounds).
 * Matches what the customer book screen shows at time index 0 on the default picker day.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";
import { loadLocalCiEnv } from "../local-ci/env.mjs";
import { LOCAL_CI_STATE_DIR } from "../local-ci/fixtures.mjs";

loadLocalCiEnv();

const db = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function seedJson() {
  return JSON.parse(fs.readFileSync(path.resolve(LOCAL_CI_STATE_DIR, "seed.json"), "utf8"));
}

function cairoDayStartUtc(dayOffset = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date())
    .reduce((acc, p) => {
      if (p.type !== "literal") acc[p.type] = p.value;
      return acc;
    }, /** @type {Record<string, string>} */ ({}));
  const base = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00+02:00`);
  base.setUTCDate(base.getUTCDate() + dayOffset);
  return base;
}

function overlaps(busy, startMs, endMs) {
  return busy.some((b) => {
    const a0 = new Date(b.start_at ?? b.start).getTime();
    const a1 = new Date(b.end_at ?? b.end).getTime();
    return startMs < a1 && endMs > a0;
  });
}

export async function firstQuranBookableSlotIso() {
  const providerId = seedJson().emulator?.providers?.quran;
  if (!providerId) throw new Error("emulator quran provider missing in seed.json");

  const { data: provider, error: pErr } = await db
    .from("providers")
    .select("min_notice_hours, buffer_minutes, vacation_mode")
    .eq("id", providerId)
    .single();
  if (pErr) throw pErr;
  if (provider.vacation_mode) throw new Error("quran provider on vacation in seed");

  const minNoticeMs = (provider.min_notice_hours ?? 2) * 3_600_000;
  const bufferMs = (provider.buffer_minutes ?? 0) * 60_000;
  const now = Date.now();

  for (let dayOffset = 0; dayOffset < 10; dayOffset += 1) {
    const dayStart = cairoDayStartUtc(dayOffset);
    const dayEnd = new Date(dayStart.getTime() + 24 * 3_600_000);
    const { data: busy, error: bErr } = await db.rpc("provider_busy_ranges", {
      p_provider_id: providerId,
      p_from: dayStart.toISOString(),
      p_to: dayEnd.toISOString(),
    });
    if (bErr) throw bErr;
    const ranges = busy ?? [];

    for (let hour = 8; hour < 22; hour += 1) {
      const start = new Date(dayStart.getTime() + hour * 3_600_000);
      const end = new Date(start.getTime() + 60 * 60_000);
      if (start.getTime() < now + minNoticeMs) continue;
      const startMs = start.getTime();
      const endMs = end.getTime() + bufferMs;
      if (!overlaps(ranges, startMs, endMs)) {
        return { start_at: start.toISOString(), end_at: end.toISOString() };
      }
    }
  }
  throw new Error("no bookable quran slot found in peek window");
}

if (process.argv[1]?.endsWith("peek-quran-slot.mjs")) {
  firstQuranBookableSlotIso()
    .then((slot) => {
      console.log(JSON.stringify(slot));
    })
    .catch((err) => {
      console.error(err.message || err);
      process.exit(1);
    });
}