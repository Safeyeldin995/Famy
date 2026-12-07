import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const migration = readFileSync(
  "supabase/migrations/20261206210000_family_member_clinical_health_consent.sql",
  "utf8",
);

beforeAll(async () => {
  await db.exec(`
    CREATE TABLE public.family_members (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name text NOT NULL DEFAULT 'Child',
      relationship text NOT NULL DEFAULT 'son',
      relationship_other text,
      date_of_birth date NOT NULL DEFAULT '2018-01-01',
      allergies text,
      medical_notes text,
      medications text,
      elder_conditions jsonb,
      doctor_name text,
      doctor_phone text,
      phone text,
      emergency_contact_name text,
      emergency_contact_phone text,
      clinical_health_consent_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT '2024-06-01T10:00:00Z',
      updated_at timestamptz NOT NULL DEFAULT '2025-01-15T12:00:00Z'
    );
    INSERT INTO public.family_members (full_name, allergies, medical_notes)
    VALUES ('Legacy Child', 'nuts', 'asthma');
  `);
  await db.exec(migration);
  await db.exec(`
    CREATE TRIGGER trg_validate_family_member BEFORE INSERT OR UPDATE ON public.family_members
      FOR EACH ROW EXECUTE FUNCTION public.tg_validate_family_member();
  `);
});

afterAll(() => db.close());

describe("family member clinical health consent migration", () => {
  it("backfills consent for legacy health data", async () => {
    const { rows } = await db.query<{ clinical_health_consent_at: string }>(
      `SELECT clinical_health_consent_at::text AS clinical_health_consent_at
         FROM public.family_members WHERE full_name = 'Legacy Child'`,
    );
    expect(rows[0]?.clinical_health_consent_at).toContain("2025-01-15");
  });

  it("allows renaming when health data already has backfilled consent", async () => {
    await db.query(
      `UPDATE public.family_members SET full_name = 'Renamed Child' WHERE full_name = 'Legacy Child'`,
    );
    const { rows } = await db.query<{ full_name: string }>(
      `SELECT full_name FROM public.family_members`,
    );
    expect(rows[0]?.full_name).toBe("Renamed Child");
  });

  it("does not rewrite consent on rerun", async () => {
    const before = await db.query<{ clinical_health_consent_at: string }>(
      `SELECT clinical_health_consent_at::text AS clinical_health_consent_at FROM public.family_members LIMIT 1`,
    );
    await db.exec(migration);
    const after = await db.query<{ clinical_health_consent_at: string }>(
      `SELECT clinical_health_consent_at::text AS clinical_health_consent_at FROM public.family_members LIMIT 1`,
    );
    expect(after.rows[0]?.clinical_health_consent_at).toBe(
      before.rows[0]?.clinical_health_consent_at,
    );
  });
});
