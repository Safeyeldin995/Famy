-- Emulator-only extras on top of seed.sql (see emulator-seed.mjs).
-- Runs only against the throwaway `supabase start` database. User actions go
-- through the app's RPCs and RLS by acting as that user; fixture plumbing that
-- has no app path (moving a lesson to "starting now", a review on an old
-- lesson) runs as the database owner.
--
-- psql variables: admin_id, customer_id, tutor_id, quran_id, music_id,
-- sitter_id, quran_phone, music_phone, sitter_phone, tutor_phone,
-- child_a_name, child_a_rel, child_a_dob, child_b_name, child_b_rel,
-- child_b_dob, area_en, area_ar, area_lat, area_lng, quran_price,
-- quran_online_price, music_price, sitter_hourly, sitter_extra, sitter_max.

\set ON_ERROR_STOP on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.act_as(p_uid uuid, p_aal text DEFAULT 'aal1')
RETURNS void LANGUAGE sql AS $$
  SELECT
    set_config('request.jwt.claims',
      json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, false),
    set_config('request.jwt.claim.sub', p_uid::text, false),
    set_config('request.jwt.claim.role', 'authenticated', false);
$$;

CREATE OR REPLACE FUNCTION pg_temp.act_as_system()
RETURNS void LANGUAGE sql AS $$
  SELECT
    set_config('request.jwt.claims', '', false),
    set_config('request.jwt.claim.sub', '', false),
    set_config('request.jwt.claim.role', '', false);
$$;

-- The web journeys may have switched school tutoring off and on again; the
-- tutor's pending request below needs it on, as seed.sql leaves it.
UPDATE public.categories SET is_active = true WHERE slug = 'tutoring';

-- Production's launch scope (admin → الإعدادات → الأقسام): the four doors are
-- on, Quran and languages online and at home, music at home only. The local
-- replay starts from the migration defaults, so mirror that here.
UPDATE public.categories SET is_active = true
WHERE slug IN ('quran', 'music', 'languages', 'babysitting', 'elderly-care');
UPDATE public.categories SET online_allowed = true WHERE slug IN ('quran', 'languages');
UPDATE public.categories SET online_allowed = false WHERE slug IN ('music', 'babysitting');
UPDATE public.services SET is_active = true
WHERE slug IN (
  'quran-lessons', 'music-lessons', 'hourly-babysitting',
  'elderly-companionship', 'elderly-daily-assistance', 'elderly-overnight-assistance', 'elderly-doctor-escort'
);
UPDATE public.services SET online_allowed = true WHERE slug = 'quran-lessons';
UPDATE public.services SET online_allowed = false WHERE slug IN ('music-lessons', 'hourly-babysitting');

-- ---------------------------------------------------------------------------
-- 1. Service area + zone, and the customer's default address inside it.
-- ---------------------------------------------------------------------------
INSERT INTO public.settings (key, value)
VALUES ('service_areas', jsonb_build_object('areas', jsonb_build_array(
  jsonb_build_object('name', :'area_en', 'enabled', true),
  jsonb_build_object('name', '6th of October', 'enabled', true)
)))
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

INSERT INTO public.zones (name_en, name_ar, is_active, boundary_type, center_lat, center_lng, radius_km, travel_fee)
VALUES (:'area_en', :'area_ar', true, 'circle', :area_lat, :area_lng, 20, 0);

SELECT pg_temp.act_as(:'customer_id');
SET ROLE authenticated;
INSERT INTO public.addresses (user_id, label, line1, city, area, country, lat, lng, is_default)
VALUES (:'customer_id', 'home', 'شارع التجربة 12', 'Giza', :'area_en', 'EG', :area_lat, :area_lng, true);
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 2. Phones for the new providers.
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as_system();
SELECT set_config('famy.allow_phone_write', 'on', false);
UPDATE public.profiles SET phone = :'quran_phone', phone_verified = true WHERE id = :'quran_id';
UPDATE public.profiles SET phone = :'music_phone', phone_verified = true WHERE id = :'music_id';
UPDATE public.profiles SET phone = :'sitter_phone', phone_verified = true WHERE id = :'sitter_id';
UPDATE public.profiles SET phone = :'nurse_phone', phone_verified = true WHERE id = :'nurse_id';
UPDATE public.profiles SET phone = :'applicant_phone', phone_verified = true WHERE id = :'applicant_id';

-- ---------------------------------------------------------------------------
-- 3. One approved provider per door.
-- ---------------------------------------------------------------------------
INSERT INTO public.providers (
  profile_id, bio_ar, bio_en, years_experience, languages, hourly_rate, city,
  is_active, onboarding_status, offering_mode, governorate,
  min_notice_hours, max_advance_days, buffer_minutes, max_children_per_booking
) VALUES
  (:'quran_id', 'محفظة قرآن للأطفال والكبار، تجربة محلية.', 'Quran teacher (emulator fixture).',
   8, ARRAY['ar'], 0, 'Giza', true, 'DRAFT', 'both', 'giza', 0, 60, 0, NULL),
  (:'music_id', 'مدرس بيانو في البيت، تجربة محلية.', 'Piano teacher at home (emulator fixture).',
   5, ARRAY['ar', 'en'], 0, 'Giza', true, 'DRAFT', 'in_person', 'giza', 0, 60, 0, NULL),
  (:'sitter_id', 'جليسة أطفال بخبرة، تجربة محلية.', 'Babysitter (emulator fixture).',
   6, ARRAY['ar'], :sitter_hourly, 'Giza', true, 'DRAFT', 'in_person', 'giza', 0, 60, 0, :sitter_max),
  (:'nurse_id', 'ممرضة منزلية مرخصة، تجربة محلية.', 'Licensed home nurse (emulator fixture).',
   10, ARRAY['ar'], :nurse_hourly, 'Giza', true, 'DRAFT', 'in_person', 'giza', 0, 60, 0, NULL);

-- The applicant (26-provider-apply) has birth date, governorate and a profile photo already,
-- so apply step 1 is valid and the journey can move on without a camera. Still DRAFT.
INSERT INTO public.providers (
  profile_id, languages, hourly_rate, city, is_active, onboarding_status, offering_mode,
  governorate, min_notice_hours, max_advance_days, buffer_minutes
) VALUES (:'applicant_id', ARRAY['ar'], 0, 'Giza', true, 'DRAFT', 'in_person', 'giza', 0, 60, 0);
INSERT INTO public.provider_onboarding_details (provider_id, date_of_birth, governorate)
SELECT id, DATE '1990-05-10', 'giza' FROM public.providers WHERE profile_id = :'applicant_id'
ON CONFLICT (provider_id) DO UPDATE SET date_of_birth = EXCLUDED.date_of_birth, governorate = EXCLUDED.governorate;
UPDATE public.profiles SET avatar_url = :'applicant_id' || '/avatar-seed.jpg' WHERE id = :'applicant_id';

CREATE TEMP TABLE efx AS
SELECT
  (SELECT id FROM public.providers WHERE profile_id = :'quran_id') AS quran_provider,
  (SELECT id FROM public.providers WHERE profile_id = :'music_id') AS music_provider,
  (SELECT id FROM public.providers WHERE profile_id = :'sitter_id') AS sitter_provider,
  (SELECT id FROM public.providers WHERE profile_id = :'nurse_id') AS nurse_provider,
  (SELECT id FROM public.providers WHERE profile_id = :'tutor_id') AS tutor_provider,
  (SELECT id FROM public.services WHERE slug = 'quran-lessons') AS quran_service,
  (SELECT id FROM public.services WHERE slug = 'music-lessons') AS music_service,
  (SELECT id FROM public.services WHERE slug = 'hourly-babysitting') AS sitter_service,
  (SELECT id FROM public.services WHERE slug = 'elderly-companionship') AS nurse_service,
  (SELECT id FROM public.teaching_subjects WHERE code = 'quran_memorization') AS quran_subject,
  (SELECT id FROM public.teaching_subjects WHERE code = 'music_piano_keyboard') AS music_subject,
  (SELECT id FROM public.teaching_curricula WHERE code = 'na') AS na_curriculum,
  (SELECT id FROM public.teaching_levels WHERE code = 'skill_beginner') AS beginner_level,
  (SELECT id FROM public.zones WHERE name_en = :'area_en') AS zone_id;
GRANT SELECT ON efx TO authenticated;

DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM efx;
  IF r.quran_provider IS NULL OR r.music_provider IS NULL OR r.sitter_provider IS NULL
     OR r.nurse_provider IS NULL
     OR r.quran_service IS NULL OR r.music_service IS NULL OR r.sitter_service IS NULL
     OR r.nurse_service IS NULL
     OR r.quran_subject IS NULL OR r.music_subject IS NULL OR r.na_curriculum IS NULL
     OR r.beginner_level IS NULL OR r.zone_id IS NULL THEN
    RAISE EXCEPTION 'emulator seed: a catalogue row is missing (%)', row_to_json(r);
  END IF;
END $$;

INSERT INTO public.provider_services (provider_id, service_id, status)
SELECT quran_provider, quran_service, 'pending' FROM efx
UNION ALL SELECT music_provider, music_service, 'pending' FROM efx
UNION ALL SELECT sitter_provider, sitter_service, 'pending' FROM efx
UNION ALL SELECT nurse_provider, nurse_service, 'pending' FROM efx;

-- The sitter's hourly price is providers.hourly_rate (set above); the
-- catalogue's hourly babysitting service does not take a per-provider override.

INSERT INTO public.provider_teaching_capabilities (
  provider_id, service_id, subject_id, curriculum_id, level_id,
  session_duration_min, session_price, online_session_price, status
)
SELECT quran_provider, quran_service, quran_subject, na_curriculum, beginner_level,
  60, :quran_price, :quran_online_price, 'approved'
FROM efx
UNION ALL
SELECT music_provider, music_service, music_subject, na_curriculum, beginner_level,
  60, :music_price, NULL, 'approved'
FROM efx;

INSERT INTO public.availability_rules (provider_id, weekday, start_time, end_time)
SELECT p, d, '08:00'::time, '22:00'::time
FROM efx, unnest(ARRAY[quran_provider, music_provider, sitter_provider, nurse_provider]) AS p, generate_series(0, 6) AS d;

-- The sitter takes toddlers, preschool and school-age children (not babies).
INSERT INTO public.provider_age_group_capabilities (provider_id, age_group_code)
SELECT sitter_provider, g FROM efx, unnest(ARRAY['toddler', 'preschool', 'school_age']) AS g;

-- Zone coverage: the three doors' services and providers. The tutor keeps
-- only seed.sql's zone (a provider's zones must be an allowed combination).
INSERT INTO public.zone_services (zone_id, service_id)
SELECT efx.zone_id, s FROM efx, unnest(ARRAY[quran_service, music_service, sitter_service, nurse_service]) AS s
ON CONFLICT DO NOTHING;
INSERT INTO public.zone_providers (zone_id, provider_id)
SELECT efx.zone_id, p FROM efx, unnest(ARRAY[quran_provider, music_provider, sitter_provider, nurse_provider]) AS p
ON CONFLICT DO NOTHING;

-- Licensed nurse for elder-care: credentials must exist before elder-care approval.
-- Raw INSERT into providers does not create onboarding_details (unlike the app RPC).
SELECT pg_temp.act_as_system();
INSERT INTO public.provider_onboarding_details (provider_id, gender)
SELECT nurse_provider, 'female' FROM efx
ON CONFLICT (provider_id) DO UPDATE SET gender = EXCLUDED.gender;

SELECT pg_temp.act_as(:'nurse_id');
SET ROLE authenticated;
SELECT public.provider_set_elder_care_terms('nurse'::public.provider_care_type, ARRAY['diabetes', 'injections']);
SELECT public.provider_prepare_document_upload('id_card_front','image/jpeg',2048);
SELECT public.provider_finalize_document_upload(
  (SELECT nurse_provider::text FROM efx) || '/id_card_front.jpg',
  'id_card_front'
);
SELECT public.provider_prepare_document_upload('id_card_back','image/jpeg',2048);
SELECT public.provider_finalize_document_upload(
  (SELECT nurse_provider::text FROM efx) || '/id_card_back.jpg',
  'id_card_back'
);
SELECT public.provider_prepare_document_upload('nursing_syndicate_card','image/jpeg',2048);
SELECT public.provider_finalize_document_upload(
  (SELECT nurse_provider::text FROM efx) || '/nursing_syndicate_card.jpg',
  'nursing_syndicate_card'
);
SELECT public.provider_prepare_document_upload('nursing_qualification','image/jpeg',2048);
SELECT public.provider_finalize_document_upload(
  (SELECT nurse_provider::text FROM efx) || '/nursing_qualification.jpg',
  'nursing_qualification'
);
RESET ROLE;

SELECT pg_temp.act_as(:'admin_id', 'aal2');
SET ROLE authenticated;
UPDATE public.provider_documents d SET status = 'approved'
 FROM efx
WHERE d.provider_id = efx.nurse_provider
  AND d.type IN ('id_card_front', 'id_card_back', 'nursing_syndicate_card', 'nursing_qualification')
  AND d.status = 'pending';
RESET ROLE;

SELECT pg_temp.act_as_system();
UPDATE public.providers p
SET care_type = COALESCE(p.care_type, 'nurse'::public.provider_care_type),
    elder_care_skills = CASE
      WHEN COALESCE(array_length(p.elder_care_skills, 1), 0) = 0 THEN ARRAY['diabetes', 'injections']::text[]
      ELSE p.elder_care_skills
    END
FROM efx WHERE p.id = efx.nurse_provider;
UPDATE public.provider_documents d
SET status = 'approved'
FROM efx
WHERE d.provider_id = efx.nurse_provider
  AND d.type IN ('id_card_front', 'id_card_back', 'nursing_syndicate_card', 'nursing_qualification');

-- The admin approves each service (the same UPDATE the admin page sends).
SELECT pg_temp.act_as(:'admin_id', 'aal2');
SET ROLE authenticated;
UPDATE public.provider_services ps SET status = 'approved'
FROM efx
WHERE (ps.provider_id, ps.service_id) IN (
  (efx.quran_provider, efx.quran_service),
  (efx.music_provider, efx.music_service),
  (efx.sitter_provider, efx.sitter_service),
  (efx.nurse_provider, efx.nurse_service)
);
RESET ROLE;

SELECT pg_temp.act_as_system();
SELECT set_config('app.onboarding_status_transition', '1', false);
UPDATE public.providers p
SET onboarding_status = 'APPROVED', is_verified = true, is_active = true
FROM efx WHERE p.id IN (efx.quran_provider, efx.music_provider, efx.sitter_provider, efx.nurse_provider);

-- Service requirements (e.g. checks a sitter must pass) are reviewed by the
-- admin in the app; the fixture records them as waived for these test
-- providers so they are bookable.
INSERT INTO public.provider_requirement_fulfillments (provider_id, requirement_id, status, notes)
SELECT ps.provider_id, sr.id, 'waived', 'emulator fixture'
FROM public.provider_services ps
JOIN efx ON ps.provider_id IN (efx.quran_provider, efx.music_provider, efx.sitter_provider, efx.nurse_provider)
JOIN public.service_requirements sr
  ON sr.service_id = ps.service_id AND sr.is_active AND sr.required_for_provider_approval
WHERE NOT EXISTS (
  SELECT 1 FROM public.provider_requirement_fulfillments f
  WHERE f.provider_id = ps.provider_id AND f.requirement_id = sr.id
);

-- The sitter's own terms, through the app's RPC.
SELECT pg_temp.act_as(:'sitter_id');
SET ROLE authenticated;
SELECT public.provider_set_babysitting_terms(:sitter_extra, true);
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 4. Two young children for the customer (babysitting, more than one child).
SELECT set_config('efx.customer_id', :'customer_id', false);
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as(:'customer_id');
SET ROLE authenticated;
INSERT INTO public.family_members (
  customer_id, full_name, relationship, date_of_birth, is_active,
  elder_mobility, medications, clinical_health_consent_at
)
VALUES
  (:'customer_id', :'child_a_name', :'child_a_rel', :'child_a_dob'::date, true, NULL, NULL, NULL),
  (:'customer_id', :'child_b_name', :'child_b_rel', :'child_b_dob'::date, true, NULL, NULL, NULL),
  (
    :'customer_id', :'elder_name', :'elder_rel', :'elder_dob'::date, true,
    'assisted', 'دواء ضغط صباحا', NOW()
  );
RESET ROLE;

-- Every door's provider must be bookable where the journeys book or list
-- them; fail here with the reasons instead of deep inside create_booking.
DO $$
DECLARE
  r record;
  v_address uuid := (SELECT id FROM public.addresses
                      WHERE user_id = current_setting('efx.customer_id')::uuid AND is_default
                      LIMIT 1);
  v_reasons text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('quran online', (SELECT quran_provider FROM efx), (SELECT quran_service FROM efx), 'online'),
      ('quran at home', (SELECT quran_provider FROM efx), (SELECT quran_service FROM efx), 'in_person'),
      ('music at home', (SELECT music_provider FROM efx), (SELECT music_service FROM efx), 'in_person'),
      ('babysitting at home', (SELECT sitter_provider FROM efx), (SELECT sitter_service FROM efx), 'in_person'),
      ('elder care at home', (SELECT nurse_provider FROM efx), (SELECT nurse_service FROM efx), 'in_person')
    ) AS t(label, provider_id, service_id, mode)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.marketplace_eligibility_internal(
        r.provider_id, r.service_id, CASE WHEN r.mode = 'online' THEN NULL ELSE v_address END, r.mode
      ) e WHERE e.is_eligible
    ) THEN
      SELECT string_agg(array_to_string(e.failure_reasons, ','), ' | ') INTO v_reasons
      FROM public.marketplace_eligibility_internal(
        r.provider_id, r.service_id, CASE WHEN r.mode = 'online' THEN NULL ELSE v_address END, r.mode
      ) e;
      RAISE EXCEPTION 'emulator seed: % is not bookable: %', r.label, COALESCE(v_reasons, 'no eligibility row');
    END IF;
  END LOOP;
END $$;

-- Licensed nurse must appear in customer search (Maestro 24-elder-care-booking).
SELECT pg_temp.act_as(:'customer_id');
SET ROLE authenticated;
DO $$
DECLARE
  v_nurse uuid;
  v_service uuid;
  v_address uuid;
  v_count int;
BEGIN
  SELECT nurse_provider, nurse_service INTO v_nurse, v_service FROM efx;
  SELECT id INTO v_address
    FROM public.addresses
   WHERE user_id = current_setting('efx.customer_id')::uuid AND is_default
   LIMIT 1;
  IF NOT public.provider_elder_care_nurse_verified(v_nurse) THEN
    RAISE EXCEPTION 'emulator seed: nurse is not elder-care verified';
  END IF;
  SELECT count(*)::int INTO v_count
    FROM public.search_marketplace_providers(v_service, v_address, 'in_person')
   WHERE id = v_nurse;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'emulator seed: nurse missing from elder-care search (count=%)', v_count;
  END IF;
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 5. Bookings, made through create_booking as the customer.
--    quran_now:      online Quran lesson for the customer, paid, starting in
--                    a few minutes (the pre-join room opens).
--    quran_unpaid:   online Quran lesson, confirmed, not paid yet (checkout
--                    and InstaPay instructions).
--    tutor_request:  a new request the tutor still has to answer.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE emu_bookings (label text PRIMARY KEY, booking_id uuid);
GRANT ALL ON emu_bookings TO authenticated;

CREATE OR REPLACE FUNCTION pg_temp.emu_book(
  p_label text, p_provider uuid, p_service uuid, p_provider_user uuid,
  p_days int, p_hour int, p_subject text, p_curriculum text, p_level text,
  p_mode text, p_confirm boolean, p_family_member uuid DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_customer uuid := current_setting('efx.customer_id')::uuid;
  v_cap uuid;
  v_address uuid;
  v_start timestamptz;
  v_result jsonb;
  v_booking uuid;
BEGIN
  SELECT id INTO v_cap FROM public.provider_teaching_capabilities
   WHERE provider_id = p_provider AND service_id = p_service
   ORDER BY created_at LIMIT 1;
  v_start := ((now() AT TIME ZONE 'Africa/Cairo')::date + p_days + make_time(p_hour, 0, 0))
             AT TIME ZONE 'Africa/Cairo';

  IF p_mode = 'in_person' THEN
    SELECT id INTO v_address
    FROM public.addresses
    WHERE user_id = v_customer
      AND is_default = true
      AND lat IS NOT NULL
      AND lng IS NOT NULL
    LIMIT 1;
    IF v_address IS NULL THEN
      RAISE EXCEPTION 'emulator seed: customer % needs a default address for in_person booking %', v_customer, p_label;
    END IF;
  END IF;

  PERFORM pg_temp.act_as(v_customer);
  SET LOCAL ROLE authenticated;
  v_result := to_jsonb(public.create_booking(
    p_provider, p_service, v_address, v_start, v_start + interval '60 minutes',
    gen_random_uuid(), p_family_member, 'emulator seed', NULL, '[]'::jsonb, v_cap,
    p_subject, p_curriculum, p_level, NULL, p_mode
  ));
  RESET ROLE;
  v_booking := COALESCE(v_result->>'booking_id', v_result->>'id')::uuid;

  IF p_confirm THEN
    PERFORM pg_temp.act_as(p_provider_user);
    SET LOCAL ROLE authenticated;
    UPDATE public.bookings SET status = 'confirmed' WHERE id = v_booking;
    RESET ROLE;
  END IF;

  INSERT INTO emu_bookings VALUES (p_label, v_booking);
  RETURN v_booking;
END;
$$;

SELECT pg_temp.emu_book('quran_now', quran_provider, quran_service, :'quran_id'::uuid,
  2, 18, 'quran_memorization', 'na', 'skill_beginner', 'online', true) FROM efx;
SELECT pg_temp.emu_book('quran_unpaid', quran_provider, quran_service, :'quran_id'::uuid,
  3, 17, 'quran_memorization', 'na', 'skill_beginner', 'online', true) FROM efx;
-- Far from the slots the web journeys and seed.sql use for this tutor.
SELECT pg_temp.emu_book('tutor_request', tutor_provider,
  (SELECT id FROM public.services WHERE slug = 'school-subject-tutoring'), :'tutor_id'::uuid,
  9, 11, 'math', 'eg_national_lang', 'g7', 'online', false,
  -- The child from seed.sql (school tutoring books for a learner profile).
  (SELECT id FROM public.family_members
    WHERE customer_id = :'customer_id' AND education_level_id IS NOT NULL
    ORDER BY created_at LIMIT 1)) FROM efx;

-- Pay the first Quran lesson from the wallet, the way checkout does.
SELECT pg_temp.act_as(:'customer_id');
SET ROLE authenticated;
WITH b AS (
  SELECT bk.id, bk.price_total + COALESCE(bk.carried_fees_amount, 0) AS amount
  FROM public.bookings bk JOIN emu_bookings e ON e.booking_id = bk.id
  WHERE e.label = 'quran_now'
), ins AS (
  -- payment_method_type 'online' is what online checkout writes (Production rows
  -- captured from the wallet carry it too). Without it the join button stays
  -- hidden, because only card/InstaPay captures unlock the lesson room.
  INSERT INTO public.payments (booking_id, customer_id, payment_method_id, payment_method_type, amount, currency, status)
  SELECT b.id, :'customer_id', (SELECT id FROM public.payment_methods WHERE code = 'paymob'), 'online', b.amount, 'EGP', 'pending'
  FROM b
  RETURNING id
)
SELECT public.customer_apply_wallet_at_checkout(id) FROM ins;
RESET ROLE;

-- Spend what is left of seed.sql's wallet gift, so the unpaid lesson shows the
-- real choices (card, InstaPay) instead of «رصيدك يكفي الحصة دي».
SELECT public.customer_wallet_balance_internal(:'customer_id') AS emu_wallet_left \gset
SELECT pg_temp.act_as(:'admin_id', 'aal2');
SET ROLE authenticated;
SELECT public.admin_wallet_adjust(
  :'customer_id', 'debit', :emu_wallet_left, 'correction', 'تصفير رصيد تجربة المحاكي', NULL,
  'emulator-seed-wallet-zero'
)
WHERE :emu_wallet_left > 0;
RESET ROLE;

-- "Starting in a few minutes" has no app path: move the paid lesson so the
-- join window is open for the whole emulator run.
SELECT pg_temp.act_as_system();
SET session_replication_role = replica;
UPDATE public.bookings b
SET start_at = now() + interval '5 minutes',
    end_at = now() + interval '65 minutes'
FROM emu_bookings e
WHERE e.label = 'quran_now' AND b.id = e.booking_id;
SET session_replication_role = origin;

-- ---------------------------------------------------------------------------
-- 6. The tutor's review (on seed.sql's completed lesson) and payout method.
-- ---------------------------------------------------------------------------
SET session_replication_role = replica;
INSERT INTO public.reviews (booking_id, customer_id, provider_id, rating, comment)
SELECT b.id, b.customer_id, b.provider_id, 5, 'شرح ممتاز وصبور مع ابني'
FROM public.bookings b
WHERE b.provider_id = (SELECT tutor_provider FROM efx)
  AND b.status = 'completed'
  AND b.completed_at IS NOT NULL
ORDER BY b.completed_at DESC
LIMIT 1
ON CONFLICT (booking_id) DO NOTHING;
SET session_replication_role = origin;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.reviews WHERE provider_id = (SELECT tutor_provider FROM efx)
  ) THEN
    RAISE EXCEPTION 'emulator seed: the tutor has no completed lesson to review';
  END IF;
END $$;

SELECT pg_temp.act_as(:'tutor_id');
SET ROLE authenticated;
-- The database picks the primary method (the first one added).
INSERT INTO public.provider_payout_methods (provider_id, method, holder_name, wallet_phone)
SELECT tutor_provider, 'vodafone_cash', 'كريم المدرس', :'tutor_phone' FROM efx;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 7. Provider earnings visual (one provider: Quran tutor — online + at home).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.ev_capture_paymob(p_booking uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act_as_system();
  INSERT INTO public.payments (
    booking_id, customer_id, payment_method_id, payment_method_type, payment_method_code,
    method, amount, currency, status
  )
  SELECT b.id, b.customer_id, (SELECT id FROM public.payment_methods WHERE code = 'paymob'), 'online', 'paymob',
         'paymob', b.price_total + COALESCE(b.carried_fees_amount, 0), 'EGP', 'pending'
  FROM public.bookings b WHERE b.id = p_booking
    AND NOT EXISTS (SELECT 1 FROM public.payments WHERE booking_id = p_booking);
  PERFORM set_config('app.ledger_internal_capture', 'on', true);
  UPDATE public.payments
  SET status = 'captured', captured_at = now()
  WHERE booking_id = p_booking AND status <> 'captured';
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.ev_complete_visit(p_booking uuid, p_completed_at timestamptz)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act_as_system();
  SET session_replication_role = replica;
  UPDATE public.bookings
  SET status = 'completed',
      completed_at = p_completed_at,
      start_at = p_completed_at - interval '1 hour',
      end_at = p_completed_at
  WHERE id = p_booking;
  SET session_replication_role = origin;
  PERFORM public.ledger_apply_booking_shares(p_booking);
END;
$$;

-- Book on free future slots (create_booking rejects the past), then backdate in ev_complete_visit.
SELECT pg_temp.emu_book('ev_card', quran_provider, quran_service, :'quran_id'::uuid,
  20, 10, 'quran_memorization', 'na', 'skill_beginner', 'in_person', true) FROM efx;
SELECT pg_temp.ev_capture_paymob(b.booking_id) FROM emu_bookings b WHERE b.label = 'ev_card';
SELECT pg_temp.ev_complete_visit(b.booking_id, now() - interval '45 days')
FROM emu_bookings b WHERE b.label = 'ev_card';

SELECT pg_temp.emu_book('ev_cash', quran_provider, quran_service, :'quran_id'::uuid,
  21, 11, 'quran_memorization', 'na', 'skill_beginner', 'in_person', true) FROM efx;
SELECT pg_temp.act_as_system();
INSERT INTO public.payments (booking_id, customer_id, amount, status, payment_method_id, metadata)
SELECT b.booking_id, bk.customer_id, bk.price_total, 'pending',
       (SELECT id FROM public.payment_methods WHERE code = 'cash_on_delivery'), '{}'::jsonb
FROM emu_bookings b JOIN public.bookings bk ON bk.id = b.booking_id WHERE b.label = 'ev_cash';
SELECT pg_temp.ev_complete_visit(b.booking_id, now() - interval '42 days')
FROM emu_bookings b WHERE b.label = 'ev_cash';
SELECT pg_temp.act_as_system();
SELECT set_config('app.ledger_internal_capture', 'on', true);
UPDATE public.payments SET status = 'captured', captured_at = now()
WHERE booking_id = (SELECT booking_id FROM emu_bookings WHERE label = 'ev_cash');

SELECT pg_temp.emu_book('ev_upcoming', quran_provider, quran_service, :'quran_id'::uuid,
  12, 16, 'quran_memorization', 'na', 'skill_beginner', 'online', true) FROM efx;
SELECT pg_temp.ev_capture_paymob(b.booking_id) FROM emu_bookings b WHERE b.label = 'ev_upcoming';

SELECT pg_temp.emu_book('ev_cancelled', quran_provider, quran_service, :'quran_id'::uuid,
  8, 14, 'quran_memorization', 'na', 'skill_beginner', 'online', true) FROM efx;
SELECT pg_temp.ev_capture_paymob(b.booking_id) FROM emu_bookings b WHERE b.label = 'ev_cancelled';
SELECT pg_temp.act_as(:'customer_id');
SET ROLE authenticated;
SELECT public.cancel_booking(
  (SELECT booking_id FROM emu_bookings WHERE label = 'ev_cancelled'),
  (SELECT id FROM public.cancellation_reasons WHERE code = 'customer_change_of_plans' LIMIT 1),
  NULL
);
RESET ROLE;

UPDATE public.settings
SET value = '{"fee_mode":"fixed","fee_value":50,"free_cancel_hours":2}'::jsonb
WHERE key = 'cancellation_policy';

SELECT pg_temp.emu_book('ev_late_fee', quran_provider, quran_service, :'quran_id'::uuid,
  7, 15, 'quran_memorization', 'na', 'skill_beginner', 'online', true) FROM efx;
SELECT pg_temp.ev_capture_paymob(b.booking_id) FROM emu_bookings b WHERE b.label = 'ev_late_fee';
-- Fixture only: online lessons have no travel step, but late cancel after "set off" still charges a fee.
SELECT pg_temp.act_as_system();
SET session_replication_role = replica;
UPDATE public.bookings SET status = 'on_the_way'
WHERE id = (SELECT booking_id FROM emu_bookings WHERE label = 'ev_late_fee');
SET session_replication_role = origin;
SELECT pg_temp.act_as(:'customer_id');
SET ROLE authenticated;
SELECT public.cancel_booking(
  (SELECT booking_id FROM emu_bookings WHERE label = 'ev_late_fee'),
  (SELECT id FROM public.cancellation_reasons WHERE code = 'customer_change_of_plans' LIMIT 1),
  NULL
);
RESET ROLE;
SELECT pg_temp.act_as(:'admin_id', 'aal2');
SET ROLE authenticated;
SELECT public.admin_record_payment_refund(
  (SELECT p.id FROM public.payments p JOIN emu_bookings b ON b.booking_id = p.booking_id WHERE b.label = 'ev_late_fee' LIMIT 1),
  'emulator-ev-late-fee'
);
RESET ROLE;

SELECT pg_temp.emu_book('ev_review', quran_provider, quran_service, :'quran_id'::uuid,
  22, 13, 'quran_memorization', 'na', 'skill_beginner', 'online', true) FROM efx;
SELECT pg_temp.ev_capture_paymob(b.booking_id) FROM emu_bookings b WHERE b.label = 'ev_review';
SELECT pg_temp.ev_complete_visit(b.booking_id, now() - interval '38 days')
FROM emu_bookings b WHERE b.label = 'ev_review';
SELECT pg_temp.act_as(:'customer_id');
SET ROLE authenticated;
SELECT public.report_online_lesson_issue(
  (SELECT booking_id FROM emu_bookings WHERE label = 'ev_review'),
  'absence',
  'المدرس لم يحضر الحصة'
);
RESET ROLE;

-- Report for emulator-seed.mjs (parsed as JSON; ids only).
\pset tuples_only on
\pset format unaligned
SELECT json_build_object(
  'providers', json_build_object(
    'quran', (SELECT quran_provider FROM efx),
    'music', (SELECT music_provider FROM efx),
    'sitter', (SELECT sitter_provider FROM efx),
    'nurse', (SELECT nurse_provider FROM efx)
  ),
  'bookings', (SELECT json_object_agg(label, booking_id) FROM emu_bookings),
  'children', (SELECT count(*) FROM public.family_members WHERE customer_id = :'customer_id' AND is_active),
  -- The lesson-room journey (18) needs a confirmed online lesson with a
  -- captured card/wallet payment; report its state so CI shows why if not.
  'quran_now', (
    SELECT json_build_object(
      'status', bk.status, 'mode', bk.service_mode,
      'payment_status', py.status, 'payment_type', py.payment_method_type
    )
    FROM emu_bookings e JOIN public.bookings bk ON bk.id = e.booking_id
    LEFT JOIN LATERAL (
      SELECT status, payment_method_type FROM public.payments
      WHERE booking_id = bk.id ORDER BY created_at DESC LIMIT 1
    ) py ON true
    WHERE e.label = 'quran_now'
  ),
  'earnings_visual', (
    SELECT (public.provider_earnings_bookings((SELECT quran_provider FROM efx)) -> 'summary')
  )
);
