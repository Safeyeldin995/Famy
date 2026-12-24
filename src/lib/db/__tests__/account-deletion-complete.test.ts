import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asServiceRole, createProviderLifecycleDb, queryRows } from "./provider-lifecycle.harness";

// Account deletion, one test per role. Every personal value in the fixture
// carries a unique marker («PII-…»). After anonymize_account and
// scrub_deleted_auth_identities, every table in `public` and `auth` is searched
// for the markers, so a forgotten table fails here without being listed.
// Values that must stay (money, disputes, chat) use «KEEP-…» markers.

const MIGRATION = path.resolve(
  process.cwd(),
  "supabase/migrations/20261228100000_complete_account_deletion.sql",
);

const U = {
  parent: "00000000-0000-0000-0000-0000000c0001",
  student: "00000000-0000-0000-0000-0000000c0002",
  otherStudent: "00000000-0000-0000-0000-0000000c0003",
  bystander: "00000000-0000-0000-0000-0000000c0004",
  providerUser: "00000000-0000-0000-0000-0000000c0011",
  otherProviderUser: "00000000-0000-0000-0000-0000000c0012",
  provider: "00000000-0000-0000-0000-0000000c0111",
  otherProvider: "00000000-0000-0000-0000-0000000c0112",
  childBooking: "00000000-0000-0000-0000-0000000c0201",
  elderBooking: "00000000-0000-0000-0000-0000000c0202",
  lessonBooking: "00000000-0000-0000-0000-0000000c0203",
  providerBooking: "00000000-0000-0000-0000-0000000c0204",
  child: "00000000-0000-0000-0000-0000000c0301",
  elder: "00000000-0000-0000-0000-0000000c0302",
  unverified: "00000000-0000-0000-0000-0000000c0005",
  secondStudent: "00000000-0000-0000-0000-0000000c0006",
  thirdStudent: "00000000-0000-0000-0000-0000000c0007",
} as const;

let db: PGlite;

async function serviceId(slug: string): Promise<string> {
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = $1`,
    [slug],
  );
  if (!rows[0]) throw new Error(`service ${slug} missing after replay`);
  return rows[0].id;
}

/** "schema.table" -> number of rows whose text contains the marker. */
async function rowsWith(marker: string): Promise<Record<string, number>> {
  const tables = await queryRows<{ t: string }>(
    db,
    `SELECT format('%I.%I', table_schema, table_name) AS t FROM information_schema.tables
      WHERE table_schema IN ('public', 'auth') AND table_type = 'BASE TABLE' ORDER BY 1`,
  );
  const found: Record<string, number> = {};
  for (const { t } of tables) {
    const rows = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM ${t} x WHERE strpos(to_jsonb(x)::text, $1) > 0`,
      [marker],
    );
    if (rows[0]!.n > 0) found[t] = rows[0]!.n;
  }
  return found;
}

async function rowCount(table: string, where: string): Promise<number> {
  return (
    await queryRows<{ n: number }>(db, `SELECT count(*)::int AS n FROM ${table} WHERE ${where}`)
  )[0]!.n;
}

async function deleteAccount(userId: string): Promise<{ bucket: string; path: string }[]> {
  return asServiceRole(db, async () => {
    const rows = await queryRows<{ r: { storage_paths: { bucket: string; path: string }[] } }>(
      db,
      `SELECT public.anonymize_account($1::uuid, true) AS r`,
      [userId],
    );
    await db.query(`SELECT public.scrub_deleted_auth_identities($1::uuid)`, [userId]);
    return rows[0]!.r.storage_paths;
  });
}

async function seed() {
  const babysitting = await serviceId("hourly-babysitting");
  const elderCare = await serviceId("elderly-companionship");
  const lesson = await serviceId("homework-support");

  // The GoTrue tables and columns that hold personal data (minimal local shape).
  await db.exec(`
    ALTER TABLE auth.users
      ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS email_change varchar(255) DEFAULT '',
      ADD COLUMN IF NOT EXISTS phone_change text DEFAULT '';
    CREATE TABLE IF NOT EXISTS auth.identities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, provider text,
      provider_id text, identity_data jsonb, updated_at timestamptz);
    CREATE TABLE IF NOT EXISTS auth.sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, ip inet, user_agent text);
    CREATE TABLE IF NOT EXISTS auth.refresh_tokens (
      id bigserial PRIMARY KEY, user_id varchar(255), token varchar(255));
    CREATE TABLE IF NOT EXISTS auth.one_time_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, relates_to text);
    CREATE TABLE IF NOT EXISTS auth.mfa_factors (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, friendly_name text, phone text);
    CREATE TABLE IF NOT EXISTS auth.flow_state (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, provider_access_token text);
  `);

  // Fixture rows are written without triggers and foreign-key checks; the
  // deletions below run with every trigger and constraint on.
  await db.exec(`
    SET session_replication_role = replica;

    INSERT INTO auth.users (id, email, phone, raw_user_meta_data, email_change, phone_change) VALUES
      ('${U.parent}', 'PII-parent@mail.test', '201011110001',
        '{"full_name":"PII-parent-meta","picture":"https://PII-parent-pic","email":"PII-parent@mail.test","signup_role":"customer"}',
        'PII-parent-new@mail.test', 'PII-parent-newphone'),
      ('${U.student}', 'PII-student@mail.test', '201011110002', '{"full_name":"PII-student-meta"}', '', ''),
      ('${U.otherStudent}', 'other@mail.test', '201011110003', '{"full_name":"KEEP-other-student"}', '', ''),
      ('${U.bystander}', 'KEEP-bystander@mail.test', '201011110004', '{"full_name":"KEEP-bystander"}', '', ''),
      ('${U.providerUser}', 'PII-pro@mail.test', '201011110011', '{"full_name":"PII-pro-meta"}', '', ''),
      ('${U.otherProviderUser}', 'pro2@mail.test', '201011110012', '{"full_name":"KEEP-other-pro"}', '', '');
    INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
      ('${U.parent}', 'email', 'PII-parent@mail.test', '{"email":"PII-parent@mail.test","full_name":"PII-parent-identity"}'),
      ('${U.parent}', 'google', 'PII-parent-google-id', '{"name":"PII-parent-google","picture":"https://PII-parent-gpic"}'),
      ('${U.bystander}', 'google', 'KEEP-bystander-google', '{"name":"KEEP-bystander"}');
    INSERT INTO auth.sessions (user_id, ip, user_agent) VALUES
      ('${U.parent}', '10.0.0.1', 'PII-parent-ua'), ('${U.bystander}', '10.0.0.2', 'KEEP-bystander-ua');
    INSERT INTO auth.refresh_tokens (user_id, token) VALUES
      ('${U.parent}', 'PII-parent-refresh'), ('${U.bystander}', 'KEEP-bystander-refresh');
    INSERT INTO auth.one_time_tokens (user_id, relates_to) VALUES
      ('${U.parent}', 'PII-parent@mail.test'), ('${U.bystander}', 'KEEP-bystander@mail.test');

    INSERT INTO auth.mfa_factors (user_id, friendly_name) VALUES
      ('${U.parent}', 'PII-parent-factor'), ('${U.bystander}', 'KEEP-bystander-factor');
    INSERT INTO auth.flow_state (user_id, provider_access_token) VALUES
      ('${U.parent}', 'PII-parent-flow'), ('${U.bystander}', 'KEEP-bystander-flow');

    -- A phone and an email that were never confirmed.
    INSERT INTO auth.users (id, email) VALUES ('${U.unverified}', 'unconfirmed@mail.test');
    UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${U.parent}';
    INSERT INTO public.profiles (id, full_name, phone, email, locale, phone_verified) VALUES
      ('${U.unverified}', 'Unverified', '+201011110005', 'unconfirmed@mail.test', 'en', false);
    INSERT INTO public.user_roles (user_id, role) VALUES ('${U.unverified}', 'customer');
    INSERT INTO public.otp_verifications (phone, purpose, otp_hash, expires_at) VALUES
      ('+201011110005', (enum_range(NULL::public.otp_purpose))[1], 'h', now());
    INSERT INTO public.student_parent_links (id, student_id, requested_parent_phone, parent_email, status) VALUES
      ('00000000-0000-0000-0000-0000000c0411', '${U.secondStudent}', '201011110005', 'guardian@mail.test', 'notified'),
      ('00000000-0000-0000-0000-0000000c0412', '${U.thirdStudent}', '201011110009', 'unconfirmed@mail.test', 'notified'),
      ('00000000-0000-0000-0000-0000000c0413', '00000000-0000-0000-0000-0000000c0008', '201011110008', 'pii-parent@mail.test', 'notified');

    INSERT INTO public.profiles
      (id, full_name, phone, email, avatar_url, locale, phone_verified, phone_verified_at, date_of_birth, governorate, avatar_style)
    VALUES
      ('${U.parent}', 'PII-parent Sayed', '+201011110001', 'PII-parent@mail.test', '${U.bystander}/avatar-1.jpg', 'en', true, now(), '1985-02-03', NULL, 'female'),
      ('${U.student}', 'PII-student Nour', '+201011110002', 'PII-student@mail.test', NULL, 'en', true, now(), '2010-04-05', NULL, 'male'),
      ('${U.otherStudent}', 'KEEP-other-student', '+201011110003', 'other@mail.test', NULL, 'en', true, now(), '2011-01-01', NULL, NULL),
      ('${U.bystander}', 'KEEP-bystander', '+201011110004', 'KEEP-bystander@mail.test', NULL, 'en', true, now(), '1990-01-01', NULL, NULL),
      ('${U.providerUser}', 'PII-pro Hany', '+201011110011', 'PII-pro@mail.test', '${U.providerUser}/avatar-1.jpg', 'en', true, now(), '1988-06-07', NULL, 'male'),
      ('${U.otherProviderUser}', 'KEEP-other-pro', '+201011110012', 'pro2@mail.test', NULL, 'en', true, now(), NULL, NULL, NULL);
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.parent}', 'customer'), ('${U.student}', 'customer'), ('${U.otherStudent}', 'customer'),
      ('${U.bystander}', 'customer'), ('${U.providerUser}', 'provider'), ('${U.otherProviderUser}', 'provider');

    INSERT INTO public.providers (id, profile_id, hourly_rate, onboarding_status, bio_en, bio_ar, city, is_active) VALUES
      ('${U.provider}', '${U.providerUser}', 150, 'APPROVED', 'PII-pro-bio', 'PII-pro-bio-ar', 'PII-pro-city', true),
      ('${U.otherProvider}', '${U.otherProviderUser}', 150, 'APPROVED', 'KEEP-bio', 'KEEP-bio', 'KEEP-city', true);

    INSERT INTO public.bookings
      (id, customer_id, provider_id, service_id, start_at, end_at, status, price_subtotal, price_total,
       family_member_id, notes, babysitting_details, elder_care_details, needs_nursing)
    VALUES
      ('${U.childBooking}', '${U.parent}', '${U.otherProvider}', '${babysitting}', now() - interval '3 days', now() - interval '3 days' + interval '2 hours', 'completed', 300, 300,
       '${U.child}', 'KEEP-booking-note',
       '{"tasks":["play"],"pets":[],"home_presence":"alone","special_needs":[{"family_member_id":"${U.child}","note":"PII-child-need"}]}', NULL, NULL),
      ('${U.elderBooking}', '${U.parent}', '${U.otherProvider}', '${elderCare}', now() - interval '2 days', now() - interval '2 days' + interval '2 hours', 'completed', 400, 400,
       '${U.elder}', NULL, NULL,
       '{"tasks":["injections"],"home_presence":"family_present","needs_nursing":true,"address_access":{"landmark":"PII-elder-landmark","floor":"3","has_elevator":true}}', true),
      ('${U.lessonBooking}', '${U.student}', '${U.otherProvider}', '${lesson}', now() - interval '2 days', now() - interval '2 days' + interval '1 hour', 'completed', 200, 200,
       NULL, NULL, NULL, NULL, NULL),
      ('${U.providerBooking}', '${U.bystander}', '${U.provider}', '${babysitting}', now() - interval '9 days', now() - interval '9 days' + interval '2 hours', 'completed', 300, 300,
       NULL, 'KEEP-bystander-note',
       '{"tasks":["play"],"special_needs":[{"note":"KEEP-bystander-need"}]}', NULL, NULL);

    INSERT INTO public.family_members (id, customer_id, full_name, relationship, date_of_birth, medications) VALUES
      ('${U.child}', '${U.parent}', 'PII-child Mona', 'daughter', '2020-06-01', NULL),
      ('${U.elder}', '${U.parent}', 'PII-elder Hoda', 'mother', '1950-01-01', 'PII-elder-meds');
    INSERT INTO public.booking_family_member_snapshots (booking_id, family_member_id, full_name, relationship, gender, date_of_birth, phone) VALUES
      ('${U.childBooking}', '${U.child}', 'PII-child Mona', 'daughter', 'female', '2020-06-01', NULL),
      ('${U.elderBooking}', '${U.elder}', 'PII-elder Hoda', 'mother', 'female', '1950-01-01', 'PII-elder-phone');
    INSERT INTO public.booking_children (booking_id, position, family_member_id, full_name, special_needs_note) VALUES
      ('${U.childBooking}', 1, '${U.child}', 'PII-child Mona', 'PII-child-need');
    INSERT INTO public.booking_elders (booking_id, family_member_id, full_name, relationship, doctor_phone) VALUES
      ('${U.elderBooking}', '${U.elder}', 'PII-elder Hoda', 'mother', 'PII-doctor-phone');
    INSERT INTO public.booking_locations (booking_id, label, city, street, lat, lng) VALUES
      ('${U.childBooking}', 'home', 'Cairo', 'PII-street', 30.01234, 31.01234);
    INSERT INTO public.addresses (user_id, label, line1, city, lat, lng) VALUES
      ('${U.parent}', 'home', 'PII-line1', 'Cairo', 30.01234, 31.01234);
    INSERT INTO public.elder_visit_reports
      (booking_id, family_member_id, blood_pressure_systolic, blood_pressure_diastolic, medications_given, medications_other, general_condition, notes, created_by)
    VALUES ('${U.elderBooking}', '${U.elder}', 130, 85, '[{"name":"PII-visit-med"}]', 'PII-visit-other-med', 'stable', 'PII-visit-note', '${U.otherProviderUser}');

    INSERT INTO public.area_requests (user_id, lat, lng) VALUES
      ('${U.parent}', 30.01234, 31.01234), ('${U.bystander}', 30.5, 31.5);
    INSERT INTO public.tutor_demand_requests (customer_id, family_member_id, service_id, service_mode) VALUES
      ('${U.student}', NULL, '${lesson}', 'online');
    INSERT INTO public.customer_education_profiles (customer_id) VALUES ('${U.student}'), ('${U.otherStudent}');
    INSERT INTO public.favorites (user_id, provider_id) VALUES
      ('${U.parent}', '${U.otherProvider}'), ('${U.bystander}', '${U.otherProvider}');
    INSERT INTO public.device_push_tokens (user_id, token, platform) VALUES ('${U.parent}', 'PII-push-token', 'android');
    INSERT INTO public.review_translation_requests (user_id, ip_hash, chars) VALUES ('${U.parent}', 'PII-ip-hash', 5);
    INSERT INTO public.otp_verifications (phone, purpose, otp_hash, expires_at, ip_address, user_agent) VALUES
      ('+201011110001', (enum_range(NULL::public.otp_purpose))[1], 'h', now(), 'PII-otp-ip', 'PII-otp-ua'),
      ('+201011110004', (enum_range(NULL::public.otp_purpose))[1], 'h', now(), 'KEEP-otp-ip', NULL);
    INSERT INTO public.password_setup_authorizations (user_id, phone, purpose, expires_at) VALUES
      ('${U.parent}', '+201011110001', (enum_range(NULL::public.otp_purpose))[1], now());

    -- The student named the parent; another student named the parent's number
    -- before it matched an account; a third link has nothing to do with them.
    INSERT INTO public.student_parent_links (id, student_id, parent_id, requested_parent_phone, parent_email, status, decided_at) VALUES
      ('00000000-0000-0000-0000-0000000c0401', '${U.student}', '${U.parent}', '201011110001', 'pii-parent@mail.test', 'linked', now()),
      ('00000000-0000-0000-0000-0000000c0402', '${U.bystander}', NULL, '201011110001', 'someone@mail.test', 'notified', NULL),
      ('00000000-0000-0000-0000-0000000c0403', '${U.otherStudent}', '${U.bystander}', '201011110004', 'keep-bystander@mail.test', 'linked', now()),
      ('00000000-0000-0000-0000-0000000c0404', '${U.student}', '${U.bystander}', '201011110004', 'keep-bystander@mail.test', 'revoked', now());
    INSERT INTO public.parent_guardian_email_sends (student_id, parent_email, link_id) VALUES
      ('${U.student}', 'pii-parent@mail.test', '00000000-0000-0000-0000-0000000c0401'),
      ('${U.otherStudent}', 'keep-bystander@mail.test', '00000000-0000-0000-0000-0000000c0403');

    INSERT INTO public.notifications (id, user_id, channel, type, category, title, title_ar, payload, booking_id) VALUES
      ('00000000-0000-0000-0000-0000000c0501', '${U.parent}', 'in_app', 'grade', 'system', 'PII-child Mona is now in grade 2', NULL, '{}', NULL),
      ('00000000-0000-0000-0000-0000000c0502', '${U.otherProviderUser}', 'in_app', 'booking_request', 'booking', 'PII-parent Sayed requested babysitting', NULL, '{"booking_id":"${U.childBooking}"}', NULL),
      ('00000000-0000-0000-0000-0000000c0503', '${U.otherProviderUser}', 'in_app', 'lesson_report_reminder', 'booking', 'Write the report', 'اكتب تقرير حصة PII-student', '{}', '${U.lessonBooking}'),
      ('00000000-0000-0000-0000-0000000c0504', '${U.bystander}', 'in_app', 'student_parent_linked', 'system', 'PII-student Nour added you as guardian on Famy', NULL, '{"student_id":"${U.student}","student_name":"PII-student Nour"}', NULL),
      ('00000000-0000-0000-0000-0000000c0505', '${U.otherProviderUser}', 'in_app', 'booking_completed', 'booking', 'KEEP-booking completed', NULL, '{}', '${U.childBooking}'),
      ('00000000-0000-0000-0000-0000000c0506', '${U.providerUser}', 'in_app', 'review', 'provider', 'PII-pro-notice', NULL, '{}', NULL);
    INSERT INTO public.notification_outbox (id, idempotency_key, recipient_user_id, notification_id, status) VALUES
      ('00000000-0000-0000-0000-0000000c0601', 'k1', '${U.parent}', '00000000-0000-0000-0000-0000000c0501', 'sent');
    INSERT INTO public.notification_push_tickets (outbox_id, ticket_id, token) VALUES
      ('00000000-0000-0000-0000-0000000c0601', 't1', 'PII-push-token');
    INSERT INTO public.notification_email_outbox (notification_id, recipient_user_id, status, override_email) VALUES
      ('00000000-0000-0000-0000-0000000c0501', '${U.parent}', 'sent', 'PII-override@mail.test');

    -- Kept on purpose: money, disputes, chat, ratings, lesson reports.
    INSERT INTO public.payments (booking_id, customer_id, method, amount, status, proof_path) VALUES
      ('${U.childBooking}', '${U.parent}', 'instapay', 300, 'captured', 'KEEP-proof.jpg');
    INSERT INTO public.customer_wallet_entries (customer_id, direction, amount, reason, idempotency_key) VALUES
      ('${U.parent}', 'credit', 50, 'admin_credit', 'KEEP-wallet');
    INSERT INTO public.disputes (booking_id, opened_by, opened_by_role, previous_status, reason, description, status) VALUES
      ('${U.childBooking}', '${U.parent}', 'customer', 'in_progress', 'KEEP-dispute', 'KEEP-dispute-text', 'resolved');
    INSERT INTO public.conversations (id, booking_id, customer_id, provider_user_id) VALUES
      ('00000000-0000-0000-0000-0000000c0701', '${U.childBooking}', '${U.parent}', '${U.otherProviderUser}');
    INSERT INTO public.messages (conversation_id, sender_id, body, sender_role) VALUES
      ('00000000-0000-0000-0000-0000000c0701', '${U.parent}', 'KEEP-message', 'customer');
    INSERT INTO public.reviews (booking_id, customer_id, provider_id, rating, comment) VALUES
      ('${U.childBooking}', '${U.parent}', '${U.otherProvider}', 5, 'KEEP-review');
    INSERT INTO public.lesson_reports (booking_id, report_kind, covered, understanding, created_by) VALUES
      ('${U.lessonBooking}', 'tutoring', 'KEEP-lesson-report', 'good', '${U.otherProviderUser}');

    -- Provider application data.
    INSERT INTO public.provider_onboarding_details (provider_id, date_of_birth, gender, area, full_address, previous_work, child_age_groups) VALUES
      ('${U.provider}', '1988-06-07', 'male', 'PII-pro-area', 'PII-pro-address', 'PII-pro-work', '{}');
    INSERT INTO public.provider_references (provider_id, full_name, relationship, phone, notes) VALUES
      ('${U.provider}', 'PII-pro-ref', 'Work', 'PII-pro-ref-phone', 'PII-pro-ref-note'),
      ('${U.otherProvider}', 'KEEP-ref', 'Work', 'KEEP-ref-phone', NULL);
    INSERT INTO public.provider_documents (provider_id, type, storage_path) VALUES
      ('${U.provider}', 'id_card_front', '${U.provider}/id-2.jpg'),
      ('${U.provider}', 'id_card_back', '${U.otherProvider}/id-1.jpg');
    INSERT INTO public.provider_payout_methods (provider_id, method, holder_name, bank_name, account_number) VALUES
      ('${U.provider}', 'bank', 'PII-pro-holder', 'PII-pro-bank', 'PIIPROACCOUNT99');
    INSERT INTO public.provider_certificates (id, provider_id, title, issuer, file_path, status) VALUES
      ('00000000-0000-0000-0000-0000000c0801', '${U.provider}', 'PII-pro-cert', 'PII-pro-issuer', '${U.provider}/cert.pdf', 'verified');
    INSERT INTO public.provider_education (provider_id, institution, degree, proof_path) VALUES
      ('${U.provider}', 'PII-pro-school', 'PII-pro-degree', '${U.provider}/degree.pdf');
    INSERT INTO public.provider_work_experience (provider_id, role_title, place, description) VALUES
      ('${U.provider}', 'PII-pro-role', 'PII-pro-place', 'PII-pro-desc');
    INSERT INTO public.service_requirements (id, service_id, code, name_en, name_ar, requirement_type, fulfillment_mode) VALUES
      ('00000000-0000-0000-0000-0000000c0901', '${babysitting}', 'test_evidence', 'Evidence', 'Evidence', 'certification', 'provider');
    INSERT INTO public.provider_requirement_fulfillments (provider_id, requirement_id, status, evidence_storage_path, notes) VALUES
      ('${U.provider}', '00000000-0000-0000-0000-0000000c0901', 'passed', '${U.provider}/evidence.jpg', 'PII-pro-evidence-note');
    INSERT INTO public.provider_vacations (provider_id, start_date, end_date, reason) VALUES
      ('${U.provider}', current_date, current_date, 'PII-pro-vacation');
    INSERT INTO public.availability_exceptions (provider_id, date, reason) VALUES
      ('${U.provider}', current_date, 'PII-pro-dayoff');
    INSERT INTO public.provider_age_group_capabilities (provider_id, age_group_code, note) VALUES
      ('${U.provider}', 'preschool', 'PII-pro-age-note');
    INSERT INTO public.text_translations (entity_type, entity_id, field, target_lang, source_lang, source_hash, translated_text, model) VALUES
      ('provider', '${U.provider}', 'bio', 'en', 'ar', 'aaaaaaaaaaaaaaaaaaaa', 'PII-pro-bio-translated', 'm'),
      ('provider_certificate', '00000000-0000-0000-0000-0000000c0801', 'title', 'en', 'ar', 'aaaaaaaaaaaaaaaaaaaa', 'PII-pro-cert-translated', 'm');
    INSERT INTO public.provider_ledger_entries (provider_id, booking_id, kind, direction, amount, note) VALUES
      ('${U.provider}', '${U.providerBooking}', 'payout_sent', 'debit', 45, 'KEEP-ledger'),
      ('${U.provider}', '${U.providerBooking}', 'online_provider_share', 'credit', 45, 'KEEP-ledger');
    INSERT INTO public.provider_warnings (provider_id, reason, created_by) VALUES
      ('${U.provider}', 'KEEP-warning', '${U.bystander}');

    INSERT INTO storage.objects (bucket_id, name) VALUES
      ('avatars', '${U.parent}/avatar-1.jpg'), ('avatars', '${U.parent}/avatar-2.jpg'),
      ('avatars', '${U.bystander}/avatar-1.jpg'),
      ('avatars', '${U.providerUser}/avatar-1.jpg'),
      ('provider-documents', '${U.provider}/id-1.jpg'), ('provider-documents', '${U.provider}/id-2.jpg'),
      ('provider-documents', '${U.provider}/evidence.jpg'),
      ('provider-documents', '${U.otherProvider}/id-1.jpg'),
      ('provider-credentials', '${U.provider}/cert.pdf'), ('provider-credentials', '${U.provider}/degree.pdf'),
      ('payment-proofs', '${U.parent}/proof.jpg');

    SET session_replication_role = origin;

    -- An ordinary change made while the account was in use, audited as usual.
    INSERT INTO public.provider_vacations (provider_id, start_date, end_date, reason) VALUES
      ('${U.provider}', current_date + 5, current_date + 6, 'EARLIER-audited-reason');
  `);
}

const pathsOf = (paths: { bucket: string; path: string }[]) =>
  paths.map((p) => `${p.bucket}:${p.path}`).sort();

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  await db.exec("BEGIN");
  await seed();
}, 180_000);

afterAll(async () => {
  await db?.exec("ROLLBACK");
  await db?.close();
});

// The describes run in order on one database: parent, then student, then provider.
describe("customer with a child, an elder and a linked student", () => {
  let paths: { bucket: string; path: string }[];
  let keptBefore: Record<string, number>;

  beforeAll(async () => {
    keptBefore = await rowsWith("KEEP-");
    paths = await deleteAccount(U.parent);
  });

  it("leaves no personal value in any table, and writes none to the audit log", async () => {
    for (const marker of [
      "PII-parent",
      "PII-child",
      "PII-elder",
      "PII-doctor",
      "PII-visit",
      "PII-otp",
      "PII-street",
      "PII-line1",
      "PII-push-token",
      "PII-override",
      "PII-ip-hash",
      "pii-parent",
      "30.01234",
      "201011110001",
    ]) {
      expect(await rowsWith(marker), marker).toEqual({});
    }
  });

  it("clears the birth date and the rest of the profile", async () => {
    const rows = await queryRows(
      db,
      `SELECT full_name, phone, email, avatar_url, phone_verified, phone_verified_at, date_of_birth,
              governorate, avatar_style, deleted_at IS NOT NULL AS deleted
         FROM public.profiles WHERE id = $1`,
      [U.parent],
    );
    expect(rows[0]).toEqual({
      full_name: "Deleted user",
      phone: null,
      email: null,
      avatar_url: null,
      phone_verified: false,
      phone_verified_at: null,
      date_of_birth: null,
      governorate: null,
      avatar_style: null,
      deleted: true,
    });
  });

  it("removes the area request pin, favourites and guardian links that name the parent only", async () => {
    expect(await rowCount("public.area_requests", `user_id = '${U.parent}'`)).toBe(0);
    expect(await rowCount("public.area_requests", `user_id = '${U.bystander}'`)).toBe(1);
    expect(await rowCount("public.favorites", `user_id = '${U.parent}'`)).toBe(0);
    expect(await rowCount("public.favorites", `user_id = '${U.bystander}'`)).toBe(1);
    const links = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.student_parent_links ORDER BY id`,
    );
    // 0401 and 0402 name the parent by account and verified phone, 0413 by confirmed email.
    expect(links.map((l) => l.id.slice(-4))).toEqual(["0403", "0404", "0411", "0412"]);
  });

  it("keeps the visit readings and the care booking, without free text or address details", async () => {
    const report = await queryRows(
      db,
      `SELECT blood_pressure_systolic AS sys, blood_pressure_diastolic AS dia, general_condition,
              medications_given, medications_other, notes
         FROM public.elder_visit_reports WHERE booking_id = $1`,
      [U.elderBooking],
    );
    expect(report[0]).toEqual({
      sys: 130,
      dia: 85,
      general_condition: "stable",
      medications_given: [],
      medications_other: null,
      notes: null,
    });
    const bookings = await queryRows<{
      id: string;
      b: unknown;
      e: unknown;
      n: boolean;
      total: string;
    }>(
      db,
      `SELECT id, babysitting_details AS b, elder_care_details AS e, needs_nursing AS n, price_total::text AS total
         FROM public.bookings WHERE customer_id = $1 ORDER BY id`,
      [U.parent],
    );
    expect(bookings[0]).toMatchObject({
      b: { tasks: ["play"], pets: [], home_presence: "alone", special_needs: [] },
      e: null,
    });
    expect(bookings[1]).toMatchObject({
      e: {
        tasks: ["injections"],
        home_presence: "family_present",
        needs_nursing: true,
        address_access: null,
      },
      n: true,
    });
    const snap = await queryRows(
      db,
      `SELECT DISTINCT full_name, relationship, gender FROM public.booking_family_member_snapshots`,
    );
    expect(snap).toEqual([{ full_name: "Deleted user", relationship: "other", gender: null }]);
  });

  it("keeps money, disputes, chat, ratings and every other person's data", async () => {
    const after = await rowsWith("KEEP-");
    delete keptBefore["public.audit_logs"];
    expect(after).toEqual(keptBefore);
  });

  it("logs the deletion's own changes without copying the row values", async () => {
    const rows = await queryRows<{
      entity: string;
      old_values: Record<string, unknown>;
      reason: string;
    }>(
      db,
      `SELECT entity, old_values, reason FROM public.audit_logs
        WHERE entity = 'bookings' AND entity_id = $1 AND action = 'UPDATE'`,
      [U.childBooking],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.old_values).toMatchObject({ id: U.childBooking, customer_id: U.parent });
      expect(row.old_values).not.toHaveProperty("notes");
      expect(row.reason).toBe("self_service_account_deletion");
    }
  });

  it("returns the photos in the person's own folder only, older ones too", () => {
    expect(pathsOf(paths)).toEqual([
      `avatars:${U.parent}/avatar-1.jpg`,
      `avatars:${U.parent}/avatar-2.jpg`,
    ]);
  });

  it("returns the files again on a retry after a failed file removal", async () => {
    expect(pathsOf(await deleteAccount(U.parent))).toHaveLength(2);
  });

  it("removes the social login and sessions, and keeps only the signup role", async () => {
    const ids = await queryRows(
      db,
      `SELECT provider, provider_id, identity_data FROM auth.identities WHERE user_id = $1`,
      [U.parent],
    );
    const email = `deleted-${U.parent}@famio.local`;
    expect(ids).toEqual([
      { provider: "email", provider_id: email, identity_data: { sub: U.parent, email } },
    ]);
    const user = await queryRows(
      db,
      `SELECT raw_user_meta_data AS m FROM auth.users WHERE id = $1`,
      [U.parent],
    );
    expect(user[0]).toEqual({ m: { signup_role: "customer" } });
    expect(await rowCount("auth.sessions", `user_id = '${U.parent}'`)).toBe(0);
    expect(await rowCount("auth.sessions", `user_id = '${U.bystander}'`)).toBe(1);
    for (const table of ["auth.mfa_factors", "auth.flow_state"]) {
      expect(await rowCount(table, `user_id = '${U.parent}'`), table).toBe(0);
      expect(await rowCount(table, `user_id = '${U.bystander}'`), table).toBe(1);
    }
  });

  it("goes back to full audit rows and locked booking details after the deletion", async () => {
    const flag = await queryRows<{ f: string }>(
      db,
      `SELECT COALESCE(current_setting('famy.account_anonymize', true), '') AS f`,
    );
    expect(flag[0]!.f).toBe("");
    for (const column of ["babysitting_details", "elder_care_details"]) {
      await db.exec("SAVEPOINT locked");
      await expect(
        db.query(
          `UPDATE public.bookings SET ${column} = '{}'::jsonb WHERE id = '${U.providerBooking}'`,
        ),
      ).rejects.toThrow(/details cannot change/);
      await db.exec("ROLLBACK TO SAVEPOINT locked");
    }
  });
});

describe("customer whose phone and email were never confirmed", () => {
  it("leaves the pending links and sign-in codes of that phone and email alone", async () => {
    await deleteAccount(U.unverified);
    const links = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.student_parent_links WHERE id::text LIKE '%c041_' ORDER BY id`,
    );
    expect(links.map((l) => l.id.slice(-4))).toEqual(["0411", "0412"]);
    expect(await rowCount("public.otp_verifications", `phone = '+201011110005'`)).toBe(1);
  });
});

describe("student", () => {
  beforeAll(async () => {
    await deleteAccount(U.student);
  });

  it("leaves no personal value of the student, or of the guardian they named", async () => {
    expect(await rowsWith("PII-student")).toEqual({});
    expect(await rowsWith("201011110002")).toEqual({});
    expect(await rowCount("public.student_parent_links", `student_id = '${U.student}'`)).toBe(0);
    expect(
      await rowCount("public.parent_guardian_email_sends", `student_id = '${U.student}'`),
    ).toBe(0);
    expect(await rowCount("public.student_parent_links", `student_id = '${U.otherStudent}'`)).toBe(
      1,
    );
  });

  it("removes the birth date, school profile and tutor requests, and keeps the lesson", async () => {
    expect(await rowCount("public.profiles", `id = '${U.student}' AND date_of_birth IS NULL`)).toBe(
      1,
    );
    expect(
      await rowCount("public.customer_education_profiles", `customer_id = '${U.student}'`),
    ).toBe(0);
    expect(
      await rowCount("public.customer_education_profiles", `customer_id = '${U.otherStudent}'`),
    ).toBe(1);
    expect(await rowCount("public.tutor_demand_requests", `customer_id = '${U.student}'`)).toBe(0);
    expect(await rowCount("public.bookings", `id = '${U.lessonBooking}'`)).toBe(1);
    expect(await rowCount("public.lesson_reports", `booking_id = '${U.lessonBooking}'`)).toBe(1);
  });
});

describe("provider with references, documents, certificates and a payout account", () => {
  let paths: { bucket: string; path: string }[];
  beforeAll(async () => {
    paths = await deleteAccount(U.providerUser);
  });

  it("leaves no personal value in any table, and writes none to the audit log", async () => {
    expect(await rowsWith("PII-")).toEqual({});
    expect(await rowsWith("PIIPROACCOUNT99")).toEqual({});
    expect(await rowsWith("201011110011")).toEqual({});
    expect(await rowsWith("1988-06-07")).toEqual({});
  });

  it("deletes the references, credentials and payout account of this provider only", async () => {
    for (const table of [
      "provider_references",
      "provider_documents",
      "provider_certificates",
      "provider_education",
      "provider_work_experience",
      "provider_payout_methods",
    ]) {
      expect(await rowCount(`public.${table}`, `provider_id = '${U.provider}'`), table).toBe(0);
    }
    expect(await rowCount("public.provider_references", `provider_id = '${U.otherProvider}'`)).toBe(
      1,
    );
  });

  it("keeps the ledger, the booking, the approval record and the staff warning", async () => {
    expect(await rowCount("public.provider_ledger_entries", `provider_id = '${U.provider}'`)).toBe(
      2,
    );
    expect(await rowCount("public.bookings", `id = '${U.providerBooking}'`)).toBe(1);
    expect(
      await rowCount(
        "public.provider_requirement_fulfillments",
        `provider_id = '${U.provider}' AND status = 'passed'`,
      ),
    ).toBe(1);
    expect(await rowCount("public.provider_warnings", `provider_id = '${U.provider}'`)).toBe(1);
    expect(await rowsWith("KEEP-bystander-need")).toEqual({ "public.bookings": 1 });
  });

  it("does not change audit entries written before the deletion: they keep their values", async () => {
    expect(await rowsWith("EARLIER-audited-reason")).toEqual({ "public.audit_logs": 1 });
  });

  it("returns every document and certificate file in the provider's own folders only", () => {
    expect(pathsOf(paths)).toEqual([
      `avatars:${U.providerUser}/avatar-1.jpg`,
      `provider-credentials:${U.provider}/cert.pdf`,
      `provider-credentials:${U.provider}/degree.pdf`,
      `provider-documents:${U.provider}/evidence.jpg`,
      `provider-documents:${U.provider}/id-1.jpg`,
      `provider-documents:${U.provider}/id-2.jpg`,
    ]);
  });
});

describe("migration", () => {
  const PATCHED = [
    "public.anonymize_account(uuid,boolean)",
    "public.scrub_deleted_auth_identities(uuid)",
    "public.tg_audit_changes()",
    "public.tg_lock_booking_children_terms()",
    "public.tg_lock_elder_care_booking_terms()",
    "public.tg_elder_care_needs_nursing()",
  ];
  const state = () =>
    queryRows(
      db,
      `SELECT p.oid::regprocedure::text AS fn, p.proowner::regrole::text AS owner, p.prosecdef, p.proconfig,
              p.proacl::text AS acl, md5(p.prosrc) AS body
         FROM pg_proc p WHERE p.oid = ANY ($1::regprocedure[]) ORDER BY 1`,
      [PATCHED],
    );

  it("changes nothing when it runs again", async () => {
    const before = await state();
    await db.exec(readFileSync(MIGRATION, "utf8"));
    expect(await state()).toEqual(before);
  });

  it("keeps deletion callable by the service role only", async () => {
    for (const fn of [
      "public.anonymize_account(uuid,boolean)",
      "public.scrub_deleted_auth_identities(uuid)",
      "public.account_deletion_storage_paths(uuid)",
    ]) {
      const rows = await queryRows(
        db,
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
                has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
        [fn],
      );
      expect(rows[0], fn).toEqual({ anon: false, auth: false, service: true });
    }
  });

  it("stops when the live function no longer has the expected text", async () => {
    await db.exec("SAVEPOINT drift");
    await db.exec(`CREATE OR REPLACE FUNCTION public.anonymize_account(p_user_id uuid, p_confirm_wallet_forfeit boolean DEFAULT false)
      RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$ BEGIN RETURN NULL; END $$`);
    await expect(db.exec(readFileSync(MIGRATION, "utf8"))).rejects.toThrow(/expected text/);
    await db.exec("ROLLBACK TO SAVEPOINT drift");
  });
});
