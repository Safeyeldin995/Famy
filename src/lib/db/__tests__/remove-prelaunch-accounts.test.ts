import { afterEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  IDS,
  asServiceRole,
  asUser,
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
  setBookingStatusAsSystem,
} from "./booking-lifecycle.harness";
import { readMigrationFile, sanitizeMigrationForPglite } from "./migration-replay.harness";

/**
 * 20261222100000_remove_prelaunch_accounts.sql (PO decision, 22 Dec 2026).
 * The full migration chain is replayed first, so the replay itself proves the
 * migration is a no-op where these Production ids do not exist.
 */
const MIGRATION = "20261222100000_remove_prelaunch_accounts.sql";

const ADMIN = "4c2865ad-edf8-49c0-9ab3-d13c855a648d";
const PHONE_CUSTOMER = "a4625e9b-0b94-458e-93e3-feaa21830d8e";
const GOOGLE_CUSTOMER = "3aa63d8d-a0da-47ad-bbf9-b970b6be8161";
const PROVIDER_USER = "77a412a0-76fd-4f46-ab61-7ddabb36509e";
const PROVIDER = "00000000-0000-0000-0000-00000000077a";
const TARGETS = [PHONE_CUSTOMER, GOOGLE_CUSTOMER, PROVIDER_USER];

const ADMIN_PHONE = "201000000633";
const CUSTOMER_PHONE = "201000004567";
const PROVIDER_PHONE = "201000005678";

const migrationSql = () => sanitizeMigrationForPglite(readMigrationFile(MIGRATION));

/** The parts of GoTrue's auth schema the migration and a new signup touch. */
async function addAuthSchema(db: PGlite) {
  await db.exec(`
    -- pgcrypto is not available in PGlite; the replay harness already stubs crypt().
    CREATE OR REPLACE FUNCTION extensions.gen_salt(kind text)
    RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT kind || md5(random()::text) $$;
    ALTER TABLE auth.users
      ADD COLUMN IF NOT EXISTS encrypted_password text,
      ADD COLUMN IF NOT EXISTS email_change varchar(255) DEFAULT '',
      ADD COLUMN IF NOT EXISTS phone_change text DEFAULT '',
      ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb;
    CREATE UNIQUE INDEX IF NOT EXISTS users_phone_key ON auth.users (phone);
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON auth.users (email);
    CREATE TABLE IF NOT EXISTS auth.identities (
      id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      provider text NOT NULL,
      provider_id text NOT NULL,
      identity_data jsonb,
      updated_at timestamptz,
      UNIQUE (provider_id, provider)
    );
    CREATE TABLE IF NOT EXISTS auth.sessions (
      id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS auth.refresh_tokens (
      id bigserial PRIMARY KEY,
      user_id varchar(255),
      token varchar(255)
    );
  `);
}

async function seedTargets(db: PGlite) {
  // Zone, service, customer and address fixtures (and one booking on another provider).
  await seedLifecycleBooking(db);
  const service = (
    await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.services WHERE slug = 'hourly-babysitting' LIMIT 1`,
    )
  )[0]!.id;

  await db.exec(`
    INSERT INTO auth.users (id, email, phone, phone_confirmed_at, encrypted_password, raw_user_meta_data) VALUES
      ('${ADMIN}', 'phone-${ADMIN_PHONE}@famio.local', '${ADMIN_PHONE}', now(), 'admin-hash', '{"full_name":"Admin"}'),
      ('${PHONE_CUSTOMER}', 'phone-${CUSTOMER_PHONE}@famio.local', '${CUSTOMER_PHONE}', now(), 'old-hash',
        '{"full_name":"Test Customer","phone":"${CUSTOMER_PHONE}"}'),
      ('${GOOGLE_CUSTOMER}', 'family.test@gmail.com', NULL, NULL, NULL, '{"full_name":"Google Customer"}'),
      ('${PROVIDER_USER}', 'phone-${PROVIDER_PHONE}@famio.local', '${PROVIDER_PHONE}', now(), 'old-hash',
        '{"signup_role":"provider","full_name":"Test Provider","phone":"${PROVIDER_PHONE}"}');

    INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
      ('${ADMIN}', 'phone', '${ADMIN_PHONE}', '{"phone":"${ADMIN_PHONE}"}'),
      ('${PHONE_CUSTOMER}', 'email', 'phone-${CUSTOMER_PHONE}@famio.local', '{"email":"phone-${CUSTOMER_PHONE}@famio.local"}'),
      ('${PHONE_CUSTOMER}', 'phone', '${CUSTOMER_PHONE}', '{"phone":"${CUSTOMER_PHONE}"}'),
      ('${GOOGLE_CUSTOMER}', 'google', '109876543210', '{"email":"family.test@gmail.com"}'),
      ('${PROVIDER_USER}', 'phone', '${PROVIDER_PHONE}', '{"phone":"${PROVIDER_PHONE}"}');

    INSERT INTO auth.sessions (user_id) VALUES ('${ADMIN}'), ('${PHONE_CUSTOMER}'), ('${PROVIDER_USER}');
    INSERT INTO auth.refresh_tokens (user_id, token) VALUES
      ('${ADMIN}', 'a'), ('${PHONE_CUSTOMER}', 'c'), ('${PROVIDER_USER}', 'p');

    SELECT set_config('famy.allow_phone_write', 'on', false);
    UPDATE public.profiles SET phone = '0' || substr(phone_digits, 3), avatar_url = avatar
    FROM (VALUES
      ('${ADMIN}'::uuid, '${ADMIN_PHONE}', NULL),
      ('${PHONE_CUSTOMER}'::uuid, '${CUSTOMER_PHONE}', NULL),
      ('${PROVIDER_USER}'::uuid, '${PROVIDER_PHONE}', '${PROVIDER_USER}/avatar-1.png')
    ) AS v(id, phone_digits, avatar)
    WHERE public.profiles.id = v.id;
    SELECT set_config('famy.allow_phone_write', '', false);

    INSERT INTO public.providers (
      id, profile_id, hourly_rate, onboarding_status, is_active, vacation_mode,
      min_notice_hours, max_advance_days, buffer_minutes, bio_en, bio_ar, max_children_per_booking
    ) VALUES ('${PROVIDER}', '${PROVIDER_USER}', 150, 'DRAFT', true, false, 0, 365, 0, 'Bio', 'سيرة', 3);
    INSERT INTO public.zone_providers (zone_id, provider_id) VALUES ('${IDS.zone}', '${PROVIDER}');
    INSERT INTO public.provider_age_group_capabilities (provider_id, age_group_code) VALUES
      ('${PROVIDER}', 'toddler'), ('${PROVIDER}', 'preschool'), ('${PROVIDER}', 'school_age');
    INSERT INTO public.provider_services (provider_id, service_id, status) VALUES ('${PROVIDER}', '${service}', 'pending');
    INSERT INTO public.availability_rules (provider_id, weekday, start_time, end_time)
    SELECT '${PROVIDER}', day, '00:00'::time, '23:59'::time FROM generate_series(0, 6) AS day;
    INSERT INTO public.provider_documents (provider_id, type, storage_path) VALUES
      ('${PROVIDER}', 'id_card_front', '${PROVIDER}/id_card_front-1.png');
    INSERT INTO public.provider_certificates (provider_id, title, issuer, file_path) VALUES
      ('${PROVIDER}', 'First aid', 'Red Crescent', '${PROVIDER}/certificate/1.webp');
    INSERT INTO public.provider_education (provider_id, institution, degree) VALUES
      ('${PROVIDER}', 'Cairo University', 'Bachelor');
    INSERT INTO public.provider_work_experience (provider_id, role_title, place) VALUES
      ('${PROVIDER}', 'Nanny', 'Private family');
  `);

  await asUser(db, IDS.adminUser, () =>
    db.exec(
      `UPDATE public.provider_services SET status = 'approved' WHERE provider_id = '${PROVIDER}'`,
    ),
  );
  await db.exec(`
    SELECT set_config('app.onboarding_status_transition', '1', false);
    UPDATE public.providers SET onboarding_status = 'APPROVED', is_verified = true WHERE id = '${PROVIDER}';
    SELECT set_config('app.onboarding_status_transition', '', false);
  `);
  await db.exec(`
    DELETE FROM public.user_roles WHERE user_id = '${ADMIN}';
    INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN}', 'admin');
  `);
}

describe("remove pre-launch accounts migration", () => {
  let db: PGlite | undefined;

  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it("anonymizes, bans and frees the listed accounts, keeps history and leaves the admin untouched", async () => {
    db = await createBookingLifecycleDb();
    await addAuthSchema(db);
    await seedTargets(db);

    // The provider's past booking, already cancelled: it must stay as history.
    const { bookingId } = await seedLifecycleBooking(db, { providerId: PROVIDER });
    await setBookingStatusAsSystem(db, bookingId, "cancelled");

    const adminBefore = await queryRows(
      db,
      `SELECT u.email, u.phone, u.encrypted_password, u.banned_until, p.full_name, p.phone AS profile_phone, p.deleted_at
         FROM auth.users u JOIN public.profiles p ON p.id = u.id WHERE u.id = '${ADMIN}'`,
    );

    await db.exec(migrationSql());

    const users = await queryRows<{
      id: string;
      email: string;
      phone: string | null;
      encrypted_password: string | null;
      banned: boolean;
      full_name: string;
      profile_phone: string | null;
      deleted: boolean;
    }>(
      db,
      `SELECT u.id, u.email, u.phone, u.encrypted_password,
              u.banned_until > now() + interval '99 years' AS banned,
              p.full_name, p.phone AS profile_phone, p.deleted_at IS NOT NULL AS deleted
         FROM auth.users u JOIN public.profiles p ON p.id = u.id
        WHERE u.id = ANY($1::uuid[])`,
      [TARGETS],
    );
    expect(users).toHaveLength(3);
    for (const u of users) {
      expect(u.email).toBe(`deleted-${u.id}@famio.local`);
      expect(u.phone).toBeNull();
      expect(u.profile_phone).toBeNull();
      expect(u.banned).toBe(true);
      expect(u.deleted).toBe(true);
      expect(["Deleted user", "مستخدم محذوف"]).toContain(u.full_name);
      expect(u.encrypted_password).not.toBe("old-hash");
    }

    // Sessions and refresh tokens revoked only for the deleted accounts.
    const sessions = await queryRows<{ user_id: string }>(
      db,
      `SELECT user_id::text FROM auth.sessions`,
    );
    expect(sessions.map((s) => s.user_id)).toEqual([ADMIN]);
    const tokens = await queryRows<{ user_id: string }>(
      db,
      `SELECT user_id FROM auth.refresh_tokens`,
    );
    expect(tokens.map((t) => t.user_id)).toEqual([ADMIN]);

    // Phone and Google identities are gone; only the synthetic email identity is left.
    const identities = await queryRows<{ user_id: string; provider: string; provider_id: string }>(
      db,
      `SELECT user_id::text, provider, provider_id FROM auth.identities WHERE user_id = ANY($1::uuid[])`,
      [TARGETS],
    );
    expect(identities).toEqual([
      {
        user_id: PHONE_CUSTOMER,
        provider: "email",
        provider_id: `deleted-${PHONE_CUSTOMER}@famio.local`,
      },
    ]);
    const meta = await queryRows<{ has_phone: boolean }>(
      db,
      `SELECT raw_user_meta_data ? 'phone' AS has_phone FROM auth.users WHERE id = ANY($1::uuid[])`,
      [TARGETS],
    );
    expect(meta.every((m) => !m.has_phone)).toBe(true);

    // Provider: deactivated, documents and credentials removed, booking kept as history.
    const provider = await queryRows<{ deleted: boolean; is_active: boolean }>(
      db,
      `SELECT deleted_at IS NOT NULL AS deleted, is_active FROM public.providers WHERE id = '${PROVIDER}'`,
    );
    expect(provider[0]).toEqual({ deleted: true, is_active: false });
    const leftovers = await queryRows<{ n: number }>(
      db,
      `SELECT (
         (SELECT count(*) FROM public.provider_documents WHERE provider_id = '${PROVIDER}') +
         (SELECT count(*) FROM public.provider_certificates WHERE provider_id = '${PROVIDER}') +
         (SELECT count(*) FROM public.provider_education WHERE provider_id = '${PROVIDER}') +
         (SELECT count(*) FROM public.provider_work_experience WHERE provider_id = '${PROVIDER}')
       )::int AS n`,
    );
    expect(leftovers[0]?.n).toBe(0);
    const booking = await queryRows<{ status: string; provider_id: string }>(
      db,
      `SELECT status::text, provider_id::text FROM public.bookings WHERE id = '${bookingId}'`,
    );
    expect(booking[0]).toEqual({ status: "cancelled", provider_id: PROVIDER });

    // Audit trail of each deletion.
    const audits = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.audit_logs
        WHERE action = 'account_anonymized' AND entity_id = ANY($1::uuid[])`,
      [TARGETS],
    );
    expect(audits[0]?.n).toBe(3);

    // Admin untouched.
    const adminAfter = await queryRows(
      db,
      `SELECT u.email, u.phone, u.encrypted_password, u.banned_until, p.full_name, p.phone AS profile_phone, p.deleted_at
         FROM auth.users u JOIN public.profiles p ON p.id = u.id WHERE u.id = '${ADMIN}'`,
    );
    expect(adminAfter).toEqual(adminBefore);
    expect(adminAfter[0]?.deleted_at).toBeNull();

    // Re-running is a no-op.
    await db.exec(migrationSql());
    const auditsAgain = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.audit_logs
        WHERE action = 'account_anonymized' AND entity_id = ANY($1::uuid[])`,
      [TARGETS],
    );
    expect(auditsAgain[0]?.n).toBe(3);

    // The same phone number, email and Google account can sign up again as new users.
    const NEW_USER = "00000000-0000-0000-0000-0000000000e1";
    const NEW_GOOGLE = "00000000-0000-0000-0000-0000000000e2";
    await db.exec(`
      INSERT INTO auth.users (id, email, phone, phone_confirmed_at, raw_user_meta_data) VALUES
        ('${NEW_USER}', 'phone-${CUSTOMER_PHONE}@famio.local', '${CUSTOMER_PHONE}', now(), '{"full_name":"New Customer"}'),
        ('${NEW_GOOGLE}', 'family.test@gmail.com', NULL, NULL, '{"full_name":"New Google"}');
      INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
        ('${NEW_USER}', 'phone', '${CUSTOMER_PHONE}', '{"phone":"${CUSTOMER_PHONE}"}'),
        ('${NEW_GOOGLE}', 'google', '109876543210', '{"email":"family.test@gmail.com"}');
    `);
    await asServiceRole(db, () =>
      db!.exec(`
        SELECT set_config('famy.allow_phone_write', 'on', true);
        UPDATE public.profiles SET phone = '0' || substr('${CUSTOMER_PHONE}', 3) WHERE id = '${NEW_USER}';
      `),
    );
    const fresh = await queryRows<{ phone: string | null; deleted: boolean }>(
      db,
      `SELECT phone, deleted_at IS NOT NULL AS deleted FROM public.profiles WHERE id = '${NEW_USER}'`,
    );
    expect(fresh[0]).toEqual({ phone: "0" + CUSTOMER_PHONE.slice(2), deleted: false });
    const lookup = await queryRows<{ id: string | null }>(
      db,
      `SELECT public.auth_user_id_for_phone('phone-${CUSTOMER_PHONE}@famio.local', '${CUSTOMER_PHONE}')::text AS id`,
    );
    expect(lookup[0]?.id).toBe(NEW_USER);
  }, 180_000);

  it("rolls back everything when a listed account still has an active booking", async () => {
    db = await createBookingLifecycleDb();
    await addAuthSchema(db);
    await seedTargets(db);
    await seedLifecycleBooking(db, { providerId: PROVIDER, status: "confirmed" });

    await expect(db.exec(migrationSql())).rejects.toThrow(/account_deletion_blocked/);

    const deleted = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.profiles WHERE deleted_at IS NOT NULL`,
    );
    expect(deleted[0]?.n).toBe(0);
    const banned = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM auth.users WHERE banned_until IS NOT NULL`,
    );
    expect(banned[0]?.n).toBe(0);
  }, 180_000);
});
