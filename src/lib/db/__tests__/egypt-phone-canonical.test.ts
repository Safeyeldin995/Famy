import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
  tryAsAnon,
} from "./booking-lifecycle.harness";

// 20261201090000_egypt_phone_canonical.sql: every typed shape of an Egyptian
// mobile (01…, 1…, +20 then 0, 0020…, Arabic digits) is read the same way, and
// stored values keep their previous format.

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function one(sql: string, params: unknown[] = []): Promise<string | null> {
  const rows = await queryRows<{ v: string | null }>(db, sql, params);
  return rows[0]?.v ?? null;
}

const SHAPES = [
  "01012345678",
  "1012345678",
  "+201012345678",
  "+20 01012345678",
  "+2001012345678",
  "00201012345678",
  "002001012345678",
  "201012345678",
  "2001012345678",
  "010-1234-5678",
  "(010) 1234 5678",
  "٠١٠١٢٣٤٥٦٧٨",
  "۰۱۰۱۲۳۴۵۶۷۸",
];

describe("famy_eg_mobile_digits", () => {
  it("reads every common shape as 201xxxxxxxxx", async () => {
    for (const shape of SHAPES) {
      expect(await one(`SELECT public.famy_eg_mobile_digits($1) AS v`, [shape]), shape).toBe(
        "201012345678",
      );
    }
  });

  it("returns NULL for anything that is not an Egyptian mobile", async () => {
    for (const bad of ["", "123", "0225551234", "01312345678", "+441012345678", "010123456789"]) {
      expect(await one(`SELECT public.famy_eg_mobile_digits($1) AS v`, [bad]), bad).toBeNull();
    }
  });
});

describe("existing normalizers keep their stored format", () => {
  it("famy_profile_phone_digits → 201xxxxxxxxx for every shape, old behaviour otherwise", async () => {
    for (const shape of SHAPES) {
      expect(await one(`SELECT public.famy_profile_phone_digits($1) AS v`, [shape]), shape).toBe(
        "201012345678",
      );
    }
    expect(await one(`SELECT public.famy_profile_phone_digits('0225551234') AS v`)).toBe("0225551234");
    expect(await one(`SELECT public.famy_profile_phone_digits('') AS v`)).toBeNull();
  });

  it("normalize_reference_phone → +201xxxxxxxxx for every shape", async () => {
    for (const shape of SHAPES) {
      expect(await one(`SELECT public.normalize_reference_phone($1) AS v`, [shape]), shape).toBe(
        "+201012345678",
      );
    }
    expect(await one(`SELECT public.normalize_reference_phone('') AS v`)).toBeNull();
  });

  it("submit_app_launch_lead accepts the national digits the +20 field sends", async () => {
    const res = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('1012345678', 'other', 'music', NULL, 'ar')`,
    );
    expect(res.ok, res.error).toBe(true);
    const plusZero = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('+2001012345678', 'other', 'music', NULL, 'ar')`,
    );
    expect(plusZero.ok, plusZero.error).toBe(true);
    const rows = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.app_launch_leads WHERE phone = '01012345678' AND door = 'music'`,
    );
    expect(Number(rows[0]?.n)).toBe(1);
  });
});
