import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createMigrationReplayDb, replayAllMigrations } from "./migration-replay.harness";

const customerId = "00000000-0000-4000-8000-00000000a109";
const migrationDir = fileURLToPath(new URL("../../../../supabase/migrations", import.meta.url));
const guardMigration = readFileSync(
  `${migrationDir}/20261231180000_address_pin_area_guard.sql`,
  "utf8",
);
const rollbackSql = readFileSync(
  `${migrationDir}/20261231180000_address_pin_area_guard.rollback.sql`,
  "utf8",
);

const ZAYED_POLYGON = [
  { lat: 30.0685, lng: 30.9325 },
  { lat: 30.0881, lng: 30.9723 },
  { lat: 30.0391, lng: 31.0383 },
  { lat: 30.0097, lng: 30.982 },
];
const zayedPin = { lat: 30.03, lng: 30.98 };
const octoberCenter = { lat: 30.0, lng: 30.95 };
const outsidePin = { lat: 30.0444, lng: 31.2357 };

let db: PGlite;

async function asCustomer<T>(run: () => Promise<T>): Promise<T> {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [customerId]);
  await db.query("SELECT set_config('request.jwt.claim.role', 'authenticated', false)");
  await db.exec("SET ROLE authenticated");
  try {
    return await run();
  } finally {
    await db.exec("RESET ROLE");
  }
}

async function seedZones() {
  await db.query(
    `DELETE FROM public.zones WHERE id IN (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
    )`,
  );
  await db.query(
    `INSERT INTO public.zones (id, name_en, name_ar, is_active, boundary_type, polygon, travel_fee)
     VALUES ($1, 'Sheikh Zayed', 'الشيخ زايد', true, 'polygon', $2::jsonb, 0)`,
    ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", JSON.stringify(ZAYED_POLYGON)],
  );
  await db.query(
    `INSERT INTO public.zones (id, name_en, name_ar, is_active, boundary_type, center_lat, center_lng, radius_km, travel_fee)
     VALUES ($1, '6th of October', 'السادس من اكتوبر', true, 'circle', $2, $3, 15, 0)`,
    ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2", octoberCenter.lat, octoberCenter.lng],
  );
}

beforeAll(async () => {
  db = await createMigrationReplayDb();
  await replayAllMigrations(db);
  await db.exec(`
    ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb;
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${customerId}', '{"signup_role":"customer"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, full_name) VALUES ('${customerId}', 'Guard test')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_roles (user_id, role) VALUES ('${customerId}', 'customer')
    ON CONFLICT DO NOTHING;
  `);
  await seedZones();
}, 120_000);

afterAll(async () => {
  await db.close();
});

describe("address pin area guard trigger (#1098)", () => {
  beforeEach(async () => {
    await db.query("DELETE FROM public.addresses WHERE user_id = $1::uuid", [customerId]);
  });
  it("migration file matches deployed function", () => {
    expect(guardMigration).toContain("IS NOT DISTINCT FROM OLD.area");
    expect(guardMigration).toContain("ADDRESS_PIN_OUTSIDE_CHOSEN_AREA");
  });

  it("allows a matching polygon zone pin", async () => {
    await asCustomer(() =>
      db.query(
        `INSERT INTO public.addresses (user_id, label, line1, city, area, lat, lng, is_default)
         VALUES ($1, 'home', 'Street 1', 'Giza', 'Sheikh Zayed', $2, $3, true)`,
        [customerId, zayedPin.lat, zayedPin.lng],
      ),
    );
  });

  it("rejects a pin outside the chosen area", async () => {
    await expect(
      asCustomer(() =>
        db.query(
          `INSERT INTO public.addresses (user_id, label, line1, city, area, lat, lng, is_default)
           VALUES ($1, 'home', 'Street 2', 'Giza', 'Sheikh Zayed', $2, $3, false)`,
          [customerId, outsidePin.lat, outsidePin.lng],
        ),
      ),
    ).rejects.toMatchObject({ message: expect.stringContaining("ADDRESS_PIN_OUTSIDE_CHOSEN_AREA") });
  });

  it("rejects another zone name when the pin resolves elsewhere", async () => {
    await expect(
      asCustomer(() =>
        db.query(
          `INSERT INTO public.addresses (user_id, label, line1, city, area, lat, lng, is_default)
           VALUES ($1, 'home', 'Street 3', 'Giza', 'Sheikh Zayed', $2, $3, false)`,
          [customerId, octoberCenter.lat, octoberCenter.lng],
        ),
      ),
    ).rejects.toMatchObject({ message: expect.stringContaining("ADDRESS_PIN_OUTSIDE_CHOSEN_AREA") });
  });

  it("allows updating floor on a legacy mismatched row without touching area or pin", async () => {
    await db.exec(`SET session_replication_role = 'replica'`);
    const row = await db.query<{ id: string }>(
      `INSERT INTO public.addresses (user_id, label, line1, city, area, lat, lng, is_default, floor)
       VALUES ($1, 'home', 'Legacy', 'Giza', 'Sheikh Zayed', $2, $3, false, '1')
       RETURNING id`,
      [customerId, outsidePin.lat, outsidePin.lng],
    );
    await db.exec(`SET session_replication_role = 'origin'`);
    const id = row.rows[0]!.id;
    await asCustomer(() =>
      db.query(`UPDATE public.addresses SET floor = '2' WHERE id = $1::uuid`, [id]),
    );
    const saved = await db.query<{ floor: string | null }>(
      `SELECT floor FROM public.addresses WHERE id = $1`,
      [id],
    );
    expect(saved.rows[0]?.floor).toBe("2");
  });

  it("rolls back via the companion rollback script", async () => {
    await db.exec(rollbackSql);
    await db.query("SELECT set_config('request.jwt.claim.role', 'service_role', true)");
    await expect(
      db.query(
        `INSERT INTO public.addresses (user_id, label, line1, city, area, lat, lng, is_default)
         VALUES ($1, 'home', 'No guard', 'Giza', 'Sheikh Zayed', $2, $3, false)`,
        [customerId, outsidePin.lat, outsidePin.lng],
      ),
    ).resolves.toBeTruthy();
    await db.query("SELECT set_config('request.jwt.claim.role', '', true)");
    await db.exec(guardMigration);
  });
});