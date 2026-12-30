import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createMigrationReplayDb,
  grantAdminOnlyRole,
  replayAllMigrations,
} from "./migration-replay.harness";
import { queryRows } from "./provider-lifecycle.harness";

const ADMIN = "00000000-0000-0000-0000-0000000a0021";

let db: PGlite;
let measuredMs = 0;

beforeAll(async () => {
  db = await createMigrationReplayDb();
  await replayAllMigrations(db);
  await db.exec(
    "ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb",
  );
  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${ADMIN}', '{"full_name":"Scale Admin"}')
    ON CONFLICT (id) DO NOTHING;
  `);
  await grantAdminOnlyRole(db, ADMIN);

  const zones: { id: string }[] = [];
  for (let z = 0; z < 5; z++) {
    const id = randomUUID();
    await db.exec(`
      INSERT INTO public.zones (id, name_en, name_ar, is_active, boundary_type, center_lat, center_lng, radius_km, travel_fee)
      VALUES ('${id}', 'Scale zone ${z}', 'منطقة ${z}', true, 'circle', 30.05, 31.25, 25, 0);
    `);
    zones.push({ id });
  }

  const service = (
    await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.services WHERE slug = 'hourly-babysitting' LIMIT 1`,
    )
  )[0];
  if (!service) throw new Error("hourly-babysitting missing");

  await db.exec("SET session_replication_role = replica");
  for (let i = 0; i < 200; i++) {
    const userId = randomUUID();
    const providerId = randomUUID();
    const zoneId = zones[i % 5]!.id;
    await db.exec(`
      INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${userId}', '{"signup_role":"provider","full_name":"Scale ${i}"}');
      INSERT INTO public.profiles (id, full_name, phone) VALUES ('${userId}', 'Scale ${i}', '0102000${String(i).padStart(4, "0")}')
        ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${userId}', 'provider') ON CONFLICT DO NOTHING;
      INSERT INTO public.providers (
        id, profile_id, hourly_rate, onboarding_status, is_verified, is_active, offering_mode, bio_en, bio_ar
      ) VALUES (
        '${providerId}', '${userId}', 150, 'APPROVED', true, true, 'in_person', 'Bio', 'سيرة'
      );
      INSERT INTO public.provider_onboarding_details (provider_id) VALUES ('${providerId}') ON CONFLICT DO NOTHING;
      INSERT INTO public.zone_providers (provider_id, zone_id) VALUES ('${providerId}', '${zoneId}') ON CONFLICT DO NOTHING;
      INSERT INTO public.provider_services (provider_id, service_id, status) VALUES ('${providerId}', '${service.id}', 'approved')
        ON CONFLICT (provider_id, service_id) DO UPDATE SET status = 'approved';
      INSERT INTO public.availability_rules (provider_id, weekday, start_time, end_time)
      SELECT '${providerId}', d, '08:00'::time, '20:00'::time FROM generate_series(0, 6) AS d
      ON CONFLICT DO NOTHING;
    `);
  }
  await db.exec("SET session_replication_role = DEFAULT");
}, 240_000);

afterAll(async () => {
  await db?.close();
});

it("admin_providers_list returns 200 seeded providers without timing out", async () => {
  const started = performance.now();
  await db.exec("BEGIN");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [ADMIN]);
  await db.query("SELECT set_config('request.jwt.claim.aal', 'aal2', true)");
  await db.query("SELECT set_config('request.jwt.claim.role', 'authenticated', true)");
  await db.exec("SET LOCAL ROLE authenticated");
  const rows = await queryRows<{ r: { total: number; items: unknown[] } }>(
    db,
    `SELECT public.admin_providers_list(NULL, 'all', NULL, 300, 0) AS r`,
  );
  await db.exec("ROLLBACK");
  measuredMs = Math.round(performance.now() - started);
  // Logged so release notes can cite the PGlite timing for 200×5 zones.
  console.info(`admin_providers_list(300) with 200 providers / 5 zones: ${measuredMs}ms`);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.r.total).toBeGreaterThanOrEqual(200);
  expect(rows[0]!.r.items.length).toBeGreaterThanOrEqual(200);
  // PGlite budget: far below statement-timeout class failures from per-row guest search.
  expect(measuredMs).toBeLessThan(20_000);
  expect(measuredMs, `admin_providers_list(300) ms=${measuredMs}`).toBeGreaterThan(0);
});