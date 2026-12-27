-- One-time clean-up for accounts deleted before complete_account_deletion
-- (PO approval, 27 Dec 2026). Production only; no-op on empty or already-clean DBs.
-- Helper functions below are dropped at the end of this file and are not kept.

CREATE OR REPLACE FUNCTION public._cleanup_jsonb_key_has_value(p_json jsonb, p_key text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_json IS NULL THEN false
    WHEN NOT (p_json ? p_key) THEN false
    WHEN jsonb_typeof(p_json -> p_key) = 'string' THEN NULLIF(btrim(p_json ->> p_key), '') IS NOT NULL
    ELSE p_json -> p_key IS NOT NULL AND p_json -> p_key <> 'null'::jsonb
  END;
$$;

CREATE OR REPLACE FUNCTION public._cleanup_audit_row_needs_scrub(
  p_entity text, p_old jsonb, p_new jsonb, p_diff jsonb, p_reason text
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  k text;
  keys text[];
BEGIN
  keys := CASE p_entity
    WHEN 'providers' THEN ARRAY[
      'bio_ar', 'bio_en', 'city', 'governorate', 'years_experience', 'review_reason_public'
    ]
    WHEN 'provider_education' THEN ARRAY['institution', 'field_of_study', 'degree', 'start_year', 'end_year']
    WHEN 'provider_certificates' THEN ARRAY['title', 'issuer', 'issued_year', 'file_path']
    WHEN 'provider_work_experience' THEN ARRAY['place', 'role_title', 'start_year', 'end_year']
    WHEN 'bookings' THEN ARRAY['notes']
    WHEN 'booking_cancellations' THEN ARRAY['note']
    WHEN 'reviews' THEN ARRAY['comment']
    ELSE ARRAY[]::text[]
  END;

  IF p_entity = 'providers' AND NULLIF(btrim(COALESCE(p_reason, '')), '') IS NOT NULL THEN
    RETURN true;
  END IF;

  IF keys IS NULL OR array_length(keys, 1) IS NULL THEN
    RETURN false;
  END IF;

  FOREACH k IN ARRAY keys LOOP
    IF public._cleanup_jsonb_key_has_value(p_old, k)
      OR public._cleanup_jsonb_key_has_value(p_new, k)
      OR public._cleanup_jsonb_key_has_value(p_diff, k)
    THEN
      RETURN true;
    END IF;
  END LOOP;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public._cleanup_audit_scrub_jsonb(p_entity text, p_json jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_entity
    WHEN 'providers' THEN p_json - ARRAY[
      'bio_ar', 'bio_en', 'city', 'governorate', 'years_experience', 'review_reason_public'
    ]::text[]
    WHEN 'provider_education' THEN p_json - ARRAY[
      'institution', 'field_of_study', 'degree', 'start_year', 'end_year'
    ]::text[]
    WHEN 'provider_certificates' THEN p_json - ARRAY[
      'title', 'issuer', 'issued_year', 'file_path'
    ]::text[]
    WHEN 'provider_work_experience' THEN p_json - ARRAY[
      'place', 'role_title', 'start_year', 'end_year'
    ]::text[]
    WHEN 'bookings' THEN p_json - ARRAY['notes']::text[]
    WHEN 'booking_cancellations' THEN p_json - ARRAY['note']::text[]
    WHEN 'reviews' THEN p_json - ARRAY['comment']::text[]
    ELSE p_json
  END;
$$;

DO $cleanup$
DECLARE
  v_cutoff constant timestamptz := '2026-12-24 00:00:00+00';

  c_accounts constant int := 12;
  c_notifications_delete constant int := 57;
  c_provider_references_delete constant int := 3;
  c_onboarding_scrub constant int := 2;
  c_profiles_dob constant int := 1;
  c_profiles_governorate constant int := 1;
  c_audit_total constant int := 207;
  c_audit_change constant int := 67;
  c_audit_providers constant int := 45;
  c_audit_education constant int := 2;
  c_audit_certificates constant int := 3;
  c_audit_work constant int := 2;
  c_audit_bookings constant int := 8;
  c_audit_cancellations constant int := 4;
  c_audit_reviews constant int := 3;

  v_accounts int;
  v_notifications_delete int;
  v_provider_references_delete int;
  v_onboarding_scrub int;
  v_profiles_dob int;
  v_profiles_governorate int;
  v_audit_total int;
  v_audit_change int;
  v_audit_change_providers int;
  v_audit_change_education int;
  v_audit_change_certificates int;
  v_audit_change_work int;
  v_audit_change_bookings int;
  v_audit_change_cancellations int;
  v_audit_change_reviews int;
  v_audit_rows_before int;
  v_audit_rows_after int;
  v_rows int;
  v_trigger_enabled "char";
BEGIN
  SELECT count(*)::int INTO v_accounts
  FROM public.profiles
  WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff;

  SELECT count(*)::int INTO v_notifications_delete
  FROM public.notifications n
  JOIN public.profiles p ON p.id = n.user_id
  WHERE p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff;

  SELECT count(*)::int INTO v_provider_references_delete
  FROM public.provider_references r
  JOIN public.providers pr ON pr.id = r.provider_id
  JOIN public.profiles p ON p.id = pr.profile_id
  WHERE p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff;

  SELECT count(*)::int INTO v_onboarding_scrub
  FROM public.provider_onboarding_details d
  JOIN public.providers pr ON pr.id = d.provider_id
  JOIN public.profiles p ON p.id = pr.profile_id
  WHERE p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff
    AND (
      d.date_of_birth IS NOT NULL OR d.gender IS NOT NULL OR d.governorate IS NOT NULL
      OR d.area IS NOT NULL OR d.full_address IS NOT NULL OR d.previous_work IS NOT NULL
    );

  SELECT count(*)::int INTO v_profiles_dob
  FROM public.profiles
  WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff AND date_of_birth IS NOT NULL;

  SELECT count(*)::int INTO v_profiles_governorate
  FROM public.profiles
  WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff AND governorate IS NOT NULL;

  WITH target_users AS (
    SELECT id FROM public.profiles WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff
  ),
  target_providers AS (
    SELECT pr.id FROM public.providers pr JOIN target_users u ON u.id = pr.profile_id
  ),
  target_customer_booking_ids AS (
    SELECT b.id FROM public.bookings b JOIN target_users u ON u.id = b.customer_id
    UNION
    SELECT al.entity_id
    FROM public.audit_logs al
    WHERE al.entity = 'bookings'
      AND al.entity_id IS NOT NULL
      AND (
        NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
      )
  ),
  scoped AS (
    SELECT al.id, al.entity, al.old_values, al.new_values, al.diff, al.reason
    FROM public.audit_logs al
    WHERE al.actor_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_providers)
      OR (
        al.entity IN ('provider_education', 'provider_certificates', 'provider_work_experience')
        AND COALESCE(
          NULLIF(al.new_values ->> 'provider_id', ''),
          NULLIF(al.old_values ->> 'provider_id', '')
        )::uuid IN (SELECT id FROM target_providers)
      )
      OR (
        al.entity = 'bookings'
        AND (
          NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
          OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        )
      )
      OR (
        al.entity = 'booking_cancellations'
        AND COALESCE(
          NULLIF(al.new_values ->> 'booking_id', ''),
          NULLIF(al.old_values ->> 'booking_id', '')
        )::uuid IN (SELECT id FROM target_customer_booking_ids)
      )
  )
  SELECT
    count(*)::int,
    count(*) FILTER (WHERE public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int
  INTO v_audit_total, v_audit_change
  FROM scoped;

  WITH target_users AS (
    SELECT id FROM public.profiles WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff
  ),
  target_providers AS (
    SELECT pr.id FROM public.providers pr JOIN target_users u ON u.id = pr.profile_id
  ),
  target_customer_booking_ids AS (
    SELECT b.id FROM public.bookings b JOIN target_users u ON u.id = b.customer_id
    UNION
    SELECT al.entity_id
    FROM public.audit_logs al
    WHERE al.entity = 'bookings'
      AND al.entity_id IS NOT NULL
      AND (
        NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
      )
  ),
  scoped AS (
    SELECT al.entity, al.old_values, al.new_values, al.diff, al.reason
    FROM public.audit_logs al
    WHERE al.actor_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_providers)
      OR (
        al.entity IN ('provider_education', 'provider_certificates', 'provider_work_experience')
        AND COALESCE(
          NULLIF(al.new_values ->> 'provider_id', ''),
          NULLIF(al.old_values ->> 'provider_id', '')
        )::uuid IN (SELECT id FROM target_providers)
      )
      OR (
        al.entity = 'bookings'
        AND (
          NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
          OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        )
      )
      OR (
        al.entity = 'booking_cancellations'
        AND COALESCE(
          NULLIF(al.new_values ->> 'booking_id', ''),
          NULLIF(al.old_values ->> 'booking_id', '')
        )::uuid IN (SELECT id FROM target_customer_booking_ids)
      )
  )
  SELECT
    count(*) FILTER (WHERE entity = 'providers' AND public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int,
    count(*) FILTER (WHERE entity = 'provider_education' AND public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int,
    count(*) FILTER (WHERE entity = 'provider_certificates' AND public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int,
    count(*) FILTER (WHERE entity = 'provider_work_experience' AND public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int,
    count(*) FILTER (WHERE entity = 'bookings' AND public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int,
    count(*) FILTER (WHERE entity = 'booking_cancellations' AND public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int,
    count(*) FILTER (WHERE entity = 'reviews' AND public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int
  INTO
    v_audit_change_providers,
    v_audit_change_education,
    v_audit_change_certificates,
    v_audit_change_work,
    v_audit_change_bookings,
    v_audit_change_cancellations,
    v_audit_change_reviews
  FROM scoped;

  RAISE NOTICE 'cleanup_deleted_accounts accounts=%', v_accounts;
  RAISE NOTICE 'cleanup_deleted_accounts notifications_to_delete=%', v_notifications_delete;
  RAISE NOTICE 'cleanup_deleted_accounts provider_references_to_delete=%', v_provider_references_delete;
  RAISE NOTICE 'cleanup_deleted_accounts onboarding_to_scrub=%', v_onboarding_scrub;
  RAISE NOTICE 'cleanup_deleted_accounts profiles_dob_to_clear=%', v_profiles_dob;
  RAISE NOTICE 'cleanup_deleted_accounts profiles_governorate_to_clear=%', v_profiles_governorate;
  RAISE NOTICE 'cleanup_deleted_accounts audit_in_scope=%', v_audit_total;
  RAISE NOTICE 'cleanup_deleted_accounts audit_to_scrub=%', v_audit_change;
  RAISE NOTICE 'cleanup_deleted_accounts audit_providers_to_scrub=%', v_audit_change_providers;
  RAISE NOTICE 'cleanup_deleted_accounts audit_education_to_scrub=%', v_audit_change_education;
  RAISE NOTICE 'cleanup_deleted_accounts audit_certificates_to_scrub=%', v_audit_change_certificates;
  RAISE NOTICE 'cleanup_deleted_accounts audit_work_to_scrub=%', v_audit_change_work;
  RAISE NOTICE 'cleanup_deleted_accounts audit_bookings_to_scrub=%', v_audit_change_bookings;
  RAISE NOTICE 'cleanup_deleted_accounts audit_cancellations_to_scrub=%', v_audit_change_cancellations;
  RAISE NOTICE 'cleanup_deleted_accounts audit_reviews_to_scrub=%', v_audit_change_reviews;

  IF v_accounts = 0 THEN
    RETURN;
  END IF;

  IF v_accounts = c_accounts
    AND v_notifications_delete = 0
    AND v_provider_references_delete = 0
    AND v_onboarding_scrub = 0
    AND v_profiles_dob = 0
    AND v_profiles_governorate = 0
    AND v_audit_change = 0
  THEN
    RETURN;
  END IF;

  IF v_accounts <> c_accounts
    OR v_notifications_delete <> c_notifications_delete
    OR v_provider_references_delete <> c_provider_references_delete
    OR v_onboarding_scrub <> c_onboarding_scrub
    OR v_profiles_dob <> c_profiles_dob
    OR v_profiles_governorate <> c_profiles_governorate
    OR v_audit_total <> c_audit_total
    OR v_audit_change <> c_audit_change
    OR v_audit_change_providers <> c_audit_providers
    OR v_audit_change_education <> c_audit_education
    OR v_audit_change_certificates <> c_audit_certificates
    OR v_audit_change_work <> c_audit_work
    OR v_audit_change_bookings <> c_audit_bookings
    OR v_audit_change_cancellations <> c_audit_cancellations
    OR v_audit_change_reviews <> c_audit_reviews
  THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: unexpected counts';
  END IF;

  SELECT count(*)::int INTO v_audit_rows_before FROM public.audit_logs;

  PERFORM set_config('famy.account_anonymize', 'on', true);

  DELETE FROM public.notifications n
  USING public.profiles p
  WHERE p.id = n.user_id AND p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> c_notifications_delete THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: notifications deleted %, expected %', v_rows, c_notifications_delete;
  END IF;

  DELETE FROM public.provider_references r
  USING public.providers pr, public.profiles p
  WHERE r.provider_id = pr.id AND p.id = pr.profile_id
    AND p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> c_provider_references_delete THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: provider_references deleted %, expected %', v_rows, c_provider_references_delete;
  END IF;

  UPDATE public.provider_onboarding_details d
  SET
    date_of_birth = NULL,
    gender = NULL,
    governorate = NULL,
    area = NULL,
    full_address = NULL,
    previous_work = NULL
  FROM public.providers pr, public.profiles p
  WHERE d.provider_id = pr.id AND p.id = pr.profile_id
    AND p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff
    AND (
      d.date_of_birth IS NOT NULL OR d.gender IS NOT NULL OR d.governorate IS NOT NULL
      OR d.area IS NOT NULL OR d.full_address IS NOT NULL OR d.previous_work IS NOT NULL
    );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> c_onboarding_scrub THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: onboarding scrubbed %, expected %', v_rows, c_onboarding_scrub;
  END IF;

  UPDATE public.profiles
  SET date_of_birth = NULL
  WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff AND date_of_birth IS NOT NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> c_profiles_dob THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: profiles dob cleared %, expected %', v_rows, c_profiles_dob;
  END IF;

  UPDATE public.profiles
  SET governorate = NULL
  WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff AND governorate IS NOT NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> c_profiles_governorate THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: profiles governorate cleared %, expected %', v_rows, c_profiles_governorate;
  END IF;

  ALTER TABLE public.audit_logs DISABLE TRIGGER trg_audit_logs_immutable;

  WITH target_users AS (
    SELECT id FROM public.profiles WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff
  ),
  target_providers AS (
    SELECT pr.id FROM public.providers pr JOIN target_users u ON u.id = pr.profile_id
  ),
  target_customer_booking_ids AS (
    SELECT b.id FROM public.bookings b JOIN target_users u ON u.id = b.customer_id
    UNION
    SELECT al.entity_id
    FROM public.audit_logs al
    WHERE al.entity = 'bookings'
      AND al.entity_id IS NOT NULL
      AND (
        NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
      )
  ),
  scoped AS (
    SELECT al.id, al.entity, al.old_values, al.new_values, al.diff, al.reason
    FROM public.audit_logs al
    WHERE al.actor_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_providers)
      OR (
        al.entity IN ('provider_education', 'provider_certificates', 'provider_work_experience')
        AND COALESCE(
          NULLIF(al.new_values ->> 'provider_id', ''),
          NULLIF(al.old_values ->> 'provider_id', '')
        )::uuid IN (SELECT id FROM target_providers)
      )
      OR (
        al.entity = 'bookings'
        AND (
          NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
          OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        )
      )
      OR (
        al.entity = 'booking_cancellations'
        AND COALESCE(
          NULLIF(al.new_values ->> 'booking_id', ''),
          NULLIF(al.old_values ->> 'booking_id', '')
        )::uuid IN (SELECT id FROM target_customer_booking_ids)
      )
  )
  UPDATE public.audit_logs al
  SET
    old_values = public._cleanup_audit_scrub_jsonb(al.entity, al.old_values),
    new_values = public._cleanup_audit_scrub_jsonb(al.entity, al.new_values),
    diff = public._cleanup_audit_scrub_jsonb(al.entity, al.diff),
    reason = CASE WHEN al.entity = 'providers' THEN NULL ELSE al.reason END
  FROM scoped s
  WHERE al.id = s.id
    AND public._cleanup_audit_row_needs_scrub(s.entity, s.old_values, s.new_values, s.diff, s.reason);
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> c_audit_change THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: audit rows scrubbed %, expected %', v_rows, c_audit_change;
  END IF;

  ALTER TABLE public.audit_logs ENABLE TRIGGER trg_audit_logs_immutable;

  SELECT t.tgenabled INTO v_trigger_enabled
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  WHERE t.tgname = 'trg_audit_logs_immutable' AND c.relname = 'audit_logs' AND c.relnamespace = 'public'::regnamespace;
  IF v_trigger_enabled IS DISTINCT FROM 'O' THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: audit immutable trigger not enabled';
  END IF;

  SELECT count(*)::int INTO v_audit_rows_after FROM public.audit_logs;
  IF v_audit_rows_after <> v_audit_rows_before THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: audit_logs row count changed';
  END IF;

  -- Post-check: all to-scrub counts must be zero.
  SELECT count(*)::int INTO v_notifications_delete
  FROM public.notifications n
  JOIN public.profiles p ON p.id = n.user_id
  WHERE p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff;
  IF v_notifications_delete <> 0 THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: notifications remain';
  END IF;

  SELECT count(*)::int INTO v_provider_references_delete
  FROM public.provider_references r
  JOIN public.providers pr ON pr.id = r.provider_id
  JOIN public.profiles p ON p.id = pr.profile_id
  WHERE p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff;
  IF v_provider_references_delete <> 0 THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: provider_references remain';
  END IF;

  SELECT count(*)::int INTO v_onboarding_scrub
  FROM public.provider_onboarding_details d
  JOIN public.providers pr ON pr.id = d.provider_id
  JOIN public.profiles p ON p.id = pr.profile_id
  WHERE p.deleted_at IS NOT NULL AND p.deleted_at < v_cutoff
    AND (
      d.date_of_birth IS NOT NULL OR d.gender IS NOT NULL OR d.governorate IS NOT NULL
      OR d.area IS NOT NULL OR d.full_address IS NOT NULL OR d.previous_work IS NOT NULL
    );
  IF v_onboarding_scrub <> 0 THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: provider_onboarding_details remain';
  END IF;

  SELECT count(*)::int INTO v_profiles_dob
  FROM public.profiles
  WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff AND date_of_birth IS NOT NULL;
  IF v_profiles_dob <> 0 THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: profiles date_of_birth remain';
  END IF;

  SELECT count(*)::int INTO v_profiles_governorate
  FROM public.profiles
  WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff AND governorate IS NOT NULL;
  IF v_profiles_governorate <> 0 THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: profiles governorate remain';
  END IF;

  WITH target_users AS (
    SELECT id FROM public.profiles WHERE deleted_at IS NOT NULL AND deleted_at < v_cutoff
  ),
  target_providers AS (
    SELECT pr.id FROM public.providers pr JOIN target_users u ON u.id = pr.profile_id
  ),
  target_customer_booking_ids AS (
    SELECT b.id FROM public.bookings b JOIN target_users u ON u.id = b.customer_id
    UNION
    SELECT al.entity_id
    FROM public.audit_logs al
    WHERE al.entity = 'bookings'
      AND al.entity_id IS NOT NULL
      AND (
        NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
      )
  ),
  scoped AS (
    SELECT al.entity, al.old_values, al.new_values, al.diff, al.reason
    FROM public.audit_logs al
    WHERE al.actor_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_users)
      OR al.entity_id IN (SELECT id FROM target_providers)
      OR (
        al.entity IN ('provider_education', 'provider_certificates', 'provider_work_experience')
        AND COALESCE(
          NULLIF(al.new_values ->> 'provider_id', ''),
          NULLIF(al.old_values ->> 'provider_id', '')
        )::uuid IN (SELECT id FROM target_providers)
      )
      OR (
        al.entity = 'bookings'
        AND (
          NULLIF(al.new_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
          OR NULLIF(al.old_values ->> 'customer_id', '')::uuid IN (SELECT id FROM target_users)
        )
      )
      OR (
        al.entity = 'booking_cancellations'
        AND COALESCE(
          NULLIF(al.new_values ->> 'booking_id', ''),
          NULLIF(al.old_values ->> 'booking_id', '')
        )::uuid IN (SELECT id FROM target_customer_booking_ids)
      )
  )
  SELECT count(*) FILTER (WHERE public._cleanup_audit_row_needs_scrub(entity, old_values, new_values, diff, reason))::int
  INTO v_audit_change
  FROM scoped;

  IF v_audit_change <> 0 THEN
    RAISE EXCEPTION 'cleanup_deleted_accounts: audit rows still need scrub';
  END IF;

  PERFORM set_config('famy.account_anonymize', '', true);
END
$cleanup$;

DROP FUNCTION IF EXISTS public._cleanup_audit_scrub_jsonb(text, jsonb);
DROP FUNCTION IF EXISTS public._cleanup_audit_row_needs_scrub(text, jsonb, jsonb, jsonb, text);
DROP FUNCTION IF EXISTS public._cleanup_jsonb_key_has_value(jsonb, text);