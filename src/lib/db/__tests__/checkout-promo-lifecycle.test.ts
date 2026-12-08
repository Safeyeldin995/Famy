import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";

const PROMO_SCOPE = "20261127010000_promo_mode_scope.sql";
const LIFECYCLE = "20261208213000_checkout_wallet_promo_lifecycle.sql";

const IDS = {
  customer: "00000000-0000-0000-0000-0000000000c1",
  service: "00000000-0000-0000-0000-0000000000b1",
  tutoring: "00000000-0000-0000-0000-0000000000a1",
};

function readMigration(name: string): string {
  return readFileSync(path.resolve(process.cwd(), "supabase/migrations", name), "utf8");
}

const BOOTSTRAP = `
CREATE SCHEMA IF NOT EXISTS auth;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT;
  END IF;
END
$$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE TABLE public.categories (id uuid PRIMARY KEY, online_allowed boolean NOT NULL DEFAULT false);
CREATE TABLE public.services (
  id uuid PRIMARY KEY,
  category_id uuid REFERENCES public.categories(id),
  online_allowed boolean NOT NULL DEFAULT false
);
CREATE TABLE public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  description_en text,
  description_ar text,
  discount_type text NOT NULL DEFAULT 'fixed',
  discount_value numeric(10,2) NOT NULL DEFAULT 50,
  maximum_discount numeric(10,2),
  minimum_booking_amount numeric(10,2) NOT NULL DEFAULT 0,
  starts_at timestamptz,
  expires_at timestamptz,
  total_usage_limit int,
  usage_limit_per_customer int,
  usage_count int NOT NULL DEFAULT 0,
  first_booking_only boolean NOT NULL DEFAULT false,
  applicable_scope text NOT NULL DEFAULT 'all'
    CHECK (applicable_scope IN ('all','categories','services')),
  applicable_mode text NOT NULL DEFAULT 'all',
  is_active boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.promo_code_services (promo_code_id uuid, service_id uuid);
CREATE TABLE public.promo_code_categories (promo_code_id uuid, category_id uuid);
CREATE TABLE public.promo_code_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  booking_id uuid,
  discount_amount numeric(10,2) NOT NULL DEFAULT 0,
  redeemed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL,
  service_id uuid NOT NULL,
  service_mode text NOT NULL DEFAULT 'in_person',
  promo_code_id uuid,
  promo_code text
);

CREATE FUNCTION public.validate_promo_code(p_code text, p_service_id uuid, p_subtotal numeric)
RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"ok": true}'::jsonb $$;
CREATE FUNCTION public.get_active_featured_promo_codes()
RETURNS TABLE (id uuid) LANGUAGE sql AS $$ SELECT NULL::uuid WHERE false $$;

INSERT INTO public.categories (id, online_allowed) VALUES ('${IDS.tutoring}', true);
INSERT INTO public.services (id, category_id, online_allowed) VALUES ('${IDS.service}', '${IDS.tutoring}', true);
`;

describe("checkout promo lifecycle (#852)", () => {
  let db: PGlite;

  beforeEach(async () => {
    db = new PGlite();
    await db.exec(BOOTSTRAP);
    await db.exec(readMigration(PROMO_SCOPE));
    await db.exec(readMigration(LIFECYCLE));
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [IDS.customer]);
  });

  afterEach(async () => {
    await db.close();
  });

  it("archives promos 180 days after expiry without deleting redemptions", async () => {
    const promo = await db.query<{ id: string }>(
      `INSERT INTO public.promo_codes (code, is_featured, expires_at, is_active)
       VALUES ('OLD1', true, now() - interval '200 days', true)
       RETURNING id`,
    );
    const promoId = promo.rows[0]!.id;
    await db.query(
      `INSERT INTO public.promo_code_redemptions (promo_code_id, customer_id, discount_amount)
       VALUES ($1, $2, 10)`,
      [promoId, IDS.customer],
    );

    const count = await db.query(`SELECT public.archive_expired_promo_codes() AS n`);
    expect(Number((count.rows[0] as { n: number }).n)).toBeGreaterThanOrEqual(1);

    const row = await db.query<{ archived_at: string | null }>(
      `SELECT archived_at FROM public.promo_codes WHERE id = $1`,
      [promoId],
    );
    expect(row.rows[0]?.archived_at).toBeTruthy();

    const redemptions = await db.query(`SELECT id FROM public.promo_code_redemptions WHERE promo_code_id = $1`, [
      promoId,
    ]);
    expect(redemptions.rows.length).toBe(1);

    const invalid = await db.query<{ r: { ok: boolean; reason?: string } }>(
      `SELECT public.validate_promo_code('OLD1', $1::uuid, 100, 'in_person') AS r`,
      [IDS.service],
    );
    expect((invalid.rows[0]?.r as { ok: boolean }).ok).toBe(false);
  });

  it("lists checkout-available promos for a service", async () => {
    await db.query(
      `INSERT INTO public.promo_codes (code, is_featured, is_active, applicable_mode, applicable_scope)
       VALUES ('CHECKOUT1', true, true, 'online', 'all')`,
    );
    const rows = await db.query(
      `SELECT code FROM public.get_checkout_promo_codes($1::uuid, 'online', 300)`,
      [IDS.service],
    );
    expect(rows.rows.map((r) => (r as { code: string }).code)).toContain("CHECKOUT1");
  });

  it("lists checkout history for used and recently expired codes", async () => {
    const used = await db.query<{ id: string }>(
      `INSERT INTO public.promo_codes (code, is_featured, is_active)
       VALUES ('USED50', true, true) RETURNING id`,
    );
    await db.query(
      `INSERT INTO public.promo_code_redemptions (promo_code_id, customer_id, discount_amount)
       VALUES ($1, $2, 25)`,
      [used.rows[0]!.id, IDS.customer],
    );
    await db.query(
      `INSERT INTO public.promo_codes (code, is_featured, expires_at, is_active)
       VALUES ('EXP10', true, now() - interval '10 days', true)`,
    );

    const history = await db.query<{ kind: string; code: string }>(
      `SELECT kind, code FROM public.get_checkout_promo_history()`,
    );
    const codes = history.rows.map((r) => r.code);
    expect(codes).toContain("USED50");
    expect(codes).toContain("EXP10");
  });
});