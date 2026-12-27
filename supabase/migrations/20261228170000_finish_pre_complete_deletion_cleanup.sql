-- Finish clean-up of accounts deleted before complete_account_deletion (20261228100000).
-- Product Owner approval, 27 December 2026. GitHub issue #1027.
-- One transaction, counts only in NOTICE/EXCEPTION messages.

DO $$
DECLARE
  v_cutoff constant timestamptz := '2026-12-24 00:00:00+00';

  v_user_ids uuid[];
  v_provider_ids uuid[];
  v_account_count int;

  v_notifications_to_change int;
  v_provider_refs_to_change int;
  v_onboarding_to_change int;
  v_profile_dob_to_change int;

  v_audit_in_scope int;
  v_audit_to_change int;

  v_deleted_notifications int;
  v_deleted_provider_refs int;
  v_updated_onboarding int;
  v_updated_profile_dob int;
  v_audit_rows_before int;
  v_audit_rows_after int;
  v_updated_audit int;

  v_providers_audit int;
  v_education_audit int;
  v_certificates_audit int;
  v_work_audit int;
  v_bookings_audit int;
  v_cancellations_audit int;
  v_reviews_audit int;

  v_provider_keys constant text[] := ARRAY[
    'bio_ar', 'bio_en', 'city', 'governorate', 'years_experience', 'review_reason_public'
  ];
  v_education_keys constant text[] := ARRAY[
    'institution', 'field_of_study', 'degree', 'start_year', 'end_year'
  ];
  v_certificate_keys constant text[] := ARRAY[
    'title', 'issuer', 'issued_year', 'file_path'
  ];
  v_work_keys constant text[] := ARRAY['place', 'role_title', 'start_year', 'end_year'];
  v_booking_keys constant text[] := ARRAY['notes', 'cancellation_reason'];
  v_cancellation_keys constant text[] := ARRAY['note'];
  v_review_keys constant text[] := ARRAY['comment'];
BEGIN
  SELECT coalesce(array_agg(p.id ORDER BY p.id), ARRAY[]::uuid[]), count(*)::int
    INTO v_user_ids, v_account_count
  FROM public.profiles p
  WHERE p.deleted_at IS NOT NULL
    AND p.deleted_at < v_cutoff;

  IF v_user_ids IS NULL THEN
    v_user_ids := ARRAY[]::uuid[];
  END IF;

  SELECT coalesce(array_agg(pr.id ORDER BY pr.id), ARRAY[]::uuid[])
    INTO v_provider_ids
  FROM public.providers pr
  WHERE pr.profile_id = ANY (v_user_ids);

  SELECT count(*)::int INTO v_notifications_to_change
  FROM public.notifications n
  WHERE n.user_id = ANY (v_user_ids);

  SELECT count(*)::int INTO v_provider_refs_to_change
  FROM public.provider_references r
  WHERE r.provider_id = ANY (v_provider_ids);

  SELECT count(*)::int INTO v_onboarding_to_change
  FROM public.provider_onboarding_details d
  WHERE d.provider_id = ANY (v_provider_ids)
    AND (
      d.date_of_birth IS NOT NULL
      OR d.gender IS NOT NULL
      OR d.governorate IS NOT NULL
      OR d.area IS NOT NULL
      OR d.full_address IS NOT NULL
      OR d.previous_work IS NOT NULL
    );

  SELECT count(*)::int INTO v_profile_dob_to_change
  FROM public.profiles p
  WHERE p.id = ANY (v_user_ids)
    AND p.date_of_birth IS NOT NULL;

  SELECT count(*)::int INTO v_audit_in_scope
  FROM public.audit_logs al
  WHERE al.actor_id = ANY (v_user_ids)
     OR al.entity_id = ANY (v_user_ids)
     OR al.entity_id = ANY (v_provider_ids);

  SELECT count(*)::int INTO v_audit_to_change
  FROM public.audit_logs al
  WHERE (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND (
      (
        al.entity = 'providers'
        AND (
          al.reason IS NOT NULL
          OR EXISTS (
            SELECT 1
            FROM unnest(v_provider_keys) AS k(key)
            WHERE (
                al.old_values ? k.key
                AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
              )
              OR (
                al.new_values ? k.key
                AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
              )
              OR (
                al.diff ? k.key
                AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
              )
          )
        )
      )
      OR (
        al.entity = 'provider_education'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_education_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'provider_certificates'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_certificate_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'provider_work_experience'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_work_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'bookings'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_booking_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'booking_cancellations'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_cancellation_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'reviews'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_review_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
    );

  RAISE NOTICE 'pre_complete_deletion_cleanup accounts=% notifications=% provider_references=% onboarding_details=% profile_dob=% audit_in_scope=% audit_to_change=%',
    v_account_count,
    v_notifications_to_change,
    v_provider_refs_to_change,
    v_onboarding_to_change,
    v_profile_dob_to_change,
    v_audit_in_scope,
    v_audit_to_change;

  IF v_account_count = 0 THEN
    RETURN;
  END IF;

  IF v_account_count = 12
     AND v_notifications_to_change = 0
     AND v_provider_refs_to_change = 0
     AND v_onboarding_to_change = 0
     AND v_profile_dob_to_change = 0
     AND v_audit_to_change = 0 THEN
    RETURN;
  END IF;

  IF v_account_count <> 12
     OR v_notifications_to_change <> 57
     OR v_provider_refs_to_change <> 3
     OR v_onboarding_to_change <> 2
     OR v_profile_dob_to_change <> 1
     OR v_audit_in_scope <> 183
     OR v_audit_to_change <> 57 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: unexpected counts';
  END IF;

  PERFORM set_config('famy.account_anonymize', 'on', true);

  DELETE FROM public.notifications n
  WHERE n.user_id = ANY (v_user_ids);
  GET DIAGNOSTICS v_deleted_notifications = ROW_COUNT;
  IF v_deleted_notifications <> 57 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: notifications deleted %', v_deleted_notifications;
  END IF;

  DELETE FROM public.provider_references r
  WHERE r.provider_id = ANY (v_provider_ids);
  GET DIAGNOSTICS v_deleted_provider_refs = ROW_COUNT;
  IF v_deleted_provider_refs <> 3 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: provider_references deleted %', v_deleted_provider_refs;
  END IF;

  UPDATE public.provider_onboarding_details d
  SET
    date_of_birth = NULL,
    gender = NULL,
    governorate = NULL,
    area = NULL,
    full_address = NULL,
    previous_work = NULL
  WHERE d.provider_id = ANY (v_provider_ids)
    AND (
      d.date_of_birth IS NOT NULL
      OR d.gender IS NOT NULL
      OR d.governorate IS NOT NULL
      OR d.area IS NOT NULL
      OR d.full_address IS NOT NULL
      OR d.previous_work IS NOT NULL
    );
  GET DIAGNOSTICS v_updated_onboarding = ROW_COUNT;
  IF v_updated_onboarding <> 2 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: onboarding_details updated %', v_updated_onboarding;
  END IF;

  UPDATE public.profiles p
  SET date_of_birth = NULL
  WHERE p.id = ANY (v_user_ids)
    AND p.date_of_birth IS NOT NULL;
  GET DIAGNOSTICS v_updated_profile_dob = ROW_COUNT;
  IF v_updated_profile_dob <> 1 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: profile_dob updated %', v_updated_profile_dob;
  END IF;

  SELECT count(*)::int INTO v_audit_rows_before
  FROM public.audit_logs al
  WHERE al.actor_id = ANY (v_user_ids)
     OR al.entity_id = ANY (v_user_ids)
     OR al.entity_id = ANY (v_provider_ids);

  ALTER TABLE public.audit_logs DISABLE TRIGGER trg_audit_logs_immutable;

  UPDATE public.audit_logs al
  SET
    reason = NULL,
    old_values = al.old_values - v_provider_keys,
    new_values = al.new_values - v_provider_keys,
    diff = COALESCE(al.diff, '{}'::jsonb) - v_provider_keys
  WHERE al.entity = 'providers'
    AND (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND (
      al.reason IS NOT NULL
      OR EXISTS (
        SELECT 1
        FROM unnest(v_provider_keys) AS k(key)
        WHERE (
            al.old_values ? k.key
            AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
          )
          OR (
            al.new_values ? k.key
            AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
          )
          OR (
            al.diff ? k.key
            AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
          )
      )
    );
  GET DIAGNOSTICS v_providers_audit = ROW_COUNT;
  IF v_providers_audit <> 45 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: providers audit rows updated %', v_providers_audit;
  END IF;

  UPDATE public.audit_logs al
  SET
    old_values = al.old_values - v_education_keys,
    new_values = al.new_values - v_education_keys,
    diff = COALESCE(al.diff, '{}'::jsonb) - v_education_keys
  WHERE al.entity = 'provider_education'
    AND (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND EXISTS (
      SELECT 1
      FROM unnest(v_education_keys) AS k(key)
      WHERE (
          al.old_values ? k.key
          AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.new_values ? k.key
          AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.diff ? k.key
          AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
        )
    );
  GET DIAGNOSTICS v_education_audit = ROW_COUNT;
  IF v_education_audit <> 1 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: provider_education audit rows updated %', v_education_audit;
  END IF;

  UPDATE public.audit_logs al
  SET
    old_values = al.old_values - v_certificate_keys,
    new_values = al.new_values - v_certificate_keys,
    diff = COALESCE(al.diff, '{}'::jsonb) - v_certificate_keys
  WHERE al.entity = 'provider_certificates'
    AND (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND EXISTS (
      SELECT 1
      FROM unnest(v_certificate_keys) AS k(key)
      WHERE (
          al.old_values ? k.key
          AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.new_values ? k.key
          AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.diff ? k.key
          AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
        )
    );
  GET DIAGNOSTICS v_certificates_audit = ROW_COUNT;
  IF v_certificates_audit <> 1 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: provider_certificates audit rows updated %', v_certificates_audit;
  END IF;

  UPDATE public.audit_logs al
  SET
    old_values = al.old_values - v_work_keys,
    new_values = al.new_values - v_work_keys,
    diff = COALESCE(al.diff, '{}'::jsonb) - v_work_keys
  WHERE al.entity = 'provider_work_experience'
    AND (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND EXISTS (
      SELECT 1
      FROM unnest(v_work_keys) AS k(key)
      WHERE (
          al.old_values ? k.key
          AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.new_values ? k.key
          AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.diff ? k.key
          AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
        )
    );
  GET DIAGNOSTICS v_work_audit = ROW_COUNT;
  IF v_work_audit <> 1 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: provider_work_experience audit rows updated %', v_work_audit;
  END IF;

  UPDATE public.audit_logs al
  SET
    old_values = al.old_values - v_booking_keys,
    new_values = al.new_values - v_booking_keys,
    diff = COALESCE(al.diff, '{}'::jsonb) - v_booking_keys
  WHERE al.entity = 'bookings'
    AND (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND EXISTS (
      SELECT 1
      FROM unnest(v_booking_keys) AS k(key)
      WHERE (
          al.old_values ? k.key
          AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.new_values ? k.key
          AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.diff ? k.key
          AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
        )
    );
  GET DIAGNOSTICS v_bookings_audit = ROW_COUNT;
  IF v_bookings_audit <> 3 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: bookings audit rows updated %', v_bookings_audit;
  END IF;

  UPDATE public.audit_logs al
  SET
    old_values = al.old_values - v_cancellation_keys,
    new_values = al.new_values - v_cancellation_keys,
    diff = COALESCE(al.diff, '{}'::jsonb) - v_cancellation_keys
  WHERE al.entity = 'booking_cancellations'
    AND (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND EXISTS (
      SELECT 1
      FROM unnest(v_cancellation_keys) AS k(key)
      WHERE (
          al.old_values ? k.key
          AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.new_values ? k.key
          AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.diff ? k.key
          AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
        )
    );
  GET DIAGNOSTICS v_cancellations_audit = ROW_COUNT;
  IF v_cancellations_audit <> 3 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: booking_cancellations audit rows updated %', v_cancellations_audit;
  END IF;

  UPDATE public.audit_logs al
  SET
    old_values = al.old_values - v_review_keys,
    new_values = al.new_values - v_review_keys,
    diff = COALESCE(al.diff, '{}'::jsonb) - v_review_keys
  WHERE al.entity = 'reviews'
    AND (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND EXISTS (
      SELECT 1
      FROM unnest(v_review_keys) AS k(key)
      WHERE (
          al.old_values ? k.key
          AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.new_values ? k.key
          AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
        )
        OR (
          al.diff ? k.key
          AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
        )
    );
  GET DIAGNOSTICS v_reviews_audit = ROW_COUNT;
  IF v_reviews_audit <> 3 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: reviews audit rows updated %', v_reviews_audit;
  END IF;

  v_updated_audit := v_providers_audit + v_education_audit + v_certificates_audit
    + v_work_audit + v_bookings_audit + v_cancellations_audit + v_reviews_audit;
  IF v_updated_audit <> 57 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: audit rows updated total %', v_updated_audit;
  END IF;

  ALTER TABLE public.audit_logs ENABLE TRIGGER trg_audit_logs_immutable;

  SELECT count(*)::int INTO v_audit_rows_after
  FROM public.audit_logs al
  WHERE al.actor_id = ANY (v_user_ids)
     OR al.entity_id = ANY (v_user_ids)
     OR al.entity_id = ANY (v_provider_ids);

  IF v_audit_rows_after <> v_audit_rows_before OR v_audit_rows_after <> 183 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: audit row count changed';
  END IF;

  SELECT count(*)::int INTO v_notifications_to_change
  FROM public.notifications n
  WHERE n.user_id = ANY (v_user_ids);

  SELECT count(*)::int INTO v_provider_refs_to_change
  FROM public.provider_references r
  WHERE r.provider_id = ANY (v_provider_ids);

  SELECT count(*)::int INTO v_onboarding_to_change
  FROM public.provider_onboarding_details d
  WHERE d.provider_id = ANY (v_provider_ids)
    AND (
      d.date_of_birth IS NOT NULL
      OR d.gender IS NOT NULL
      OR d.governorate IS NOT NULL
      OR d.area IS NOT NULL
      OR d.full_address IS NOT NULL
      OR d.previous_work IS NOT NULL
    );

  SELECT count(*)::int INTO v_profile_dob_to_change
  FROM public.profiles p
  WHERE p.id = ANY (v_user_ids)
    AND p.date_of_birth IS NOT NULL;

  SELECT count(*)::int INTO v_audit_to_change
  FROM public.audit_logs al
  WHERE (
      al.actor_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_user_ids)
      OR al.entity_id = ANY (v_provider_ids)
    )
    AND (
      (
        al.entity = 'providers'
        AND (
          al.reason IS NOT NULL
          OR EXISTS (
            SELECT 1
            FROM unnest(v_provider_keys) AS k(key)
            WHERE (
                al.old_values ? k.key
                AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
              )
              OR (
                al.new_values ? k.key
                AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
              )
              OR (
                al.diff ? k.key
                AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
              )
          )
        )
      )
      OR (
        al.entity = 'provider_education'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_education_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'provider_certificates'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_certificate_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'provider_work_experience'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_work_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'bookings'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_booking_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'booking_cancellations'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_cancellation_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
      OR (
        al.entity = 'reviews'
        AND EXISTS (
          SELECT 1
          FROM unnest(v_review_keys) AS k(key)
          WHERE (
              al.old_values ? k.key
              AND nullif(btrim(al.old_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.new_values ? k.key
              AND nullif(btrim(al.new_values ->> k.key), '') IS NOT NULL
            )
            OR (
              al.diff ? k.key
              AND nullif(btrim(al.diff ->> k.key), '') IS NOT NULL
            )
        )
      )
    );

  IF v_notifications_to_change <> 0
     OR v_provider_refs_to_change <> 0
     OR v_onboarding_to_change <> 0
     OR v_profile_dob_to_change <> 0
     OR v_audit_to_change <> 0 THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: leftovers remain after cleanup';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE t.tgname = 'trg_audit_logs_immutable'
      AND c.relname = 'audit_logs'
      AND t.tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'pre_complete_deletion_cleanup: audit_logs immutable trigger not enabled';
  END IF;

  PERFORM set_config('famy.account_anonymize', '', true);
END;
$$;