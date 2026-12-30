import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  applyBabysittingMigration,
  createDisposableDb,
  IDS,
  readMigration,
  seedIdentities,
} from "./babysitting-capabilities-harness";
import { stableCairoBookingBaseDate } from "./cairo-stable-booking-date";

const FIXED_PACKAGES_MIGRATION = "20261005100000_fixed_price_babysitting_packages.sql";

let db: PGlite;

beforeEach(async () => {
  db = await createDisposableDb();
  await seedIdentities(db);
  await applyBabysittingMigration(db);
  await db.exec(`
    ALTER TABLE public.services ADD slug text, ADD duration_min int DEFAULT 60,
      ADD description_en text, ADD description_ar text;
    ALTER TABLE public.providers ADD is_active boolean DEFAULT true,
      ADD vacation_mode boolean DEFAULT false,
      ADD min_notice_hours int DEFAULT 0,
      ADD max_advance_days int DEFAULT 365,
      ADD buffer_minutes int DEFAULT 30;
    CREATE TABLE public.availability_rules (provider_id uuid, weekday smallint, start_time time, end_time time);
    CREATE TABLE public.provider_vacations (provider_id uuid, start_date date, end_date date);
    CREATE TABLE public.availability_exceptions (provider_id uuid, date date, end_date date, start_time time, end_time time, is_blocked boolean);
    DELETE FROM public.availability_rules;
    INSERT INTO public.availability_rules SELECT '${IDS.provider}', day, time '00:30', time '23:30' FROM generate_series(0,6) day;
    DROP FUNCTION IF EXISTS public.check_booking_slot(uuid,timestamptz,timestamptz,uuid);
    DROP FUNCTION IF EXISTS public.check_booking_slot(uuid,timestamptz,timestamptz,uuid,uuid);
  `);
  await db.exec(readMigration(FIXED_PACKAGES_MIGRATION));
});

afterEach(async () => {
  await db?.close();
});

async function checkSlot(cairoDate: string, startTime: string, minutes: number) {
  return db.query(
    `SELECT public.check_booking_slot($1, t, t + make_interval(mins => $3::int), NULL)
     FROM (SELECT (($2::date + $4::time) AT TIME ZONE 'Africa/Cairo') AS t) x`,
    [IDS.provider, cairoDate, minutes, startTime],
  );
}

describe("check_booking_slot accepts 30-minute start grid", () => {
  it("allows 21:00 and 21:30 starts for a 90-minute session inside 00:30–23:30 hours", async () => {
    const day = stableCairoBookingBaseDate(new Date("2026-12-30"));
    await expect(checkSlot(day, "21:00", 90)).resolves.toBeDefined();
    await expect(checkSlot(day, "21:30", 90)).resolves.toBeDefined();
  });
});