-- Account deletion removes the personal data /privacy section 7 says it removes.
--
-- The login row is renamed and banned, not deleted, so ON DELETE CASCADE never
-- runs: every table has to be cleared by anonymize_account itself. It left
-- behind the provider's references (another person's name and phone), the
-- application details (birth date, home address), certificates and study proofs,
-- the area-request map pin, guardian contacts, the birth date, notifications,
-- sign-in codes and free text about children and elders.
--
-- This migration only changes functions. It affects deletions from now on and
-- touches no stored row; accounts deleted earlier are a separate decision.
--
-- Bookings, payments, wallet, ledger, disputes, chat, ratings, lesson reports,
-- support tickets and safety records stay as before.
--
-- Also kept, and not cleaned here:
--   * audit_logs entries written before the deletion, with the values they had.
--     Only the entries the deletion itself writes are reduced to ids and status.
--   * auth.audit_log_entries (kept by Supabase Auth).
--   * Free text: bookings.notes, provider_admin_internal_notes,
--     provider_admin_section_reviews.reason, verification_records notes and
--     rejected_reason, provider_requirement_fulfillments.review_notes.
--
-- Every function is patched on its live body. A function that already has the
-- change is skipped, and a missing anchor stops the migration, so it is safe to
-- run again. CREATE OR REPLACE from pg_get_functiondef keeps the owner, the
-- grants, SECURITY DEFINER and search_path.

-- ---------------------------------------------------------------------------
-- 1. Stored files of one person: every profile photo, ID document, evidence and
--    certificate they uploaded, including files a newer upload replaced.
--    Payment receipts and dispute evidence are not listed: they stay.
CREATE OR REPLACE FUNCTION public.account_deletion_storage_paths(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH folders AS (
    SELECT 'avatars'::text AS bucket, p_user_id::text AS folder
    WHERE p_user_id IS NOT NULL
    UNION ALL
    SELECT b.bucket, pv.id::text
    FROM public.providers pv
    CROSS JOIN (VALUES ('provider-documents'), ('provider-credentials')) AS b(bucket)
    WHERE pv.profile_id = p_user_id
  )
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'path', o.name) ORDER BY o.bucket_id, o.name),
    '[]'::jsonb
  )
  FROM folders f
  JOIN storage.objects o
    ON o.bucket_id = f.bucket
   AND starts_with(o.name, f.folder || '/');
$$;

REVOKE ALL ON FUNCTION public.account_deletion_storage_paths(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_storage_paths(uuid) TO service_role;

COMMENT ON FUNCTION public.account_deletion_storage_paths(uuid) IS
  'Files to remove from storage when this person deletes the account. Used by anonymize_account.';

-- ---------------------------------------------------------------------------
-- 2. The patches. Each row: function, text that proves the patch is already in,
--    expected text (must be there exactly once), replacement. Rows of one
--    function are applied together or not at all.
DO $do$
DECLARE
  v_fn text;
  v_def text;
  v_done_marker text;
  v_patch record;
BEGIN
  CREATE TEMP TABLE _account_deletion_patch (
    n integer PRIMARY KEY, fn text NOT NULL, done_marker text NOT NULL,
    expected text NOT NULL, replacement text NOT NULL
  ) ON COMMIT DROP;

  -- ===== anonymize_account ==================================================
  INSERT INTO _account_deletion_patch VALUES
  -- The files come from the person's own folders (section 1), not from a column.
  (1, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$  v_paths jsonb := '[]'::jsonb;
  v_avatar_path text;
  v_doc record;
$t$,
$t$  v_confirmed_email text;
$t$),
  (2, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$  IF v_profile.avatar_url IS NOT NULL AND btrim(v_profile.avatar_url) <> '' AND NOT v_profile.avatar_url ~* '^https?://' THEN
    v_avatar_path := v_profile.avatar_url;
    v_paths := v_paths || jsonb_build_array(jsonb_build_object('bucket', 'avatars', 'path', v_avatar_path));
  END IF;

$t$, ''),
  (3, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$    FOR v_doc IN
      SELECT storage_path FROM public.provider_documents WHERE provider_id = v_provider_id
    LOOP
      IF v_doc.storage_path IS NOT NULL AND btrim(v_doc.storage_path) <> '' THEN
        v_paths := v_paths || jsonb_build_array(
          jsonb_build_object('bucket', 'provider-documents', 'path', v_doc.storage_path)
        );
      END IF;
    END LOOP;

$t$, ''),
  -- A second call (retry after a failed file removal) still lists the files.
  (10, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$  IF v_profile.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('storage_paths', v_paths);
  END IF;
$t$,
$t$  IF v_profile.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('storage_paths', public.account_deletion_storage_paths(p_user_id));
  END IF;

  -- On until the end of this function: opens the immutable booking snapshots for
  -- the clean-up, and keeps the removed values out of audit_logs.
  PERFORM set_config('famy.account_anonymize', 'on', true);

  -- Read before the login below is renamed.
  SELECT lower(u.email) INTO v_confirmed_email
  FROM auth.users u
  WHERE u.id = p_user_id AND u.email_confirmed_at IS NOT NULL;
$t$),
  (11, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$  END IF;

  PERFORM set_config('famy.account_anonymize', 'on', true);

  UPDATE auth.users
$t$,
$t$  END IF;

  UPDATE auth.users
$t$),
  (12, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$    DELETE FROM public.provider_payout_methods WHERE provider_id = v_provider_id;
$t$,
$t$    DELETE FROM public.provider_payout_methods WHERE provider_id = v_provider_id;
    DELETE FROM public.provider_references WHERE provider_id = v_provider_id;
    DELETE FROM public.provider_certificates WHERE provider_id = v_provider_id;
    DELETE FROM public.provider_education WHERE provider_id = v_provider_id;
    DELETE FROM public.provider_work_experience WHERE provider_id = v_provider_id;

    UPDATE public.provider_onboarding_details
    SET
      date_of_birth = NULL,
      gender = NULL,
      governorate = NULL,
      area = NULL,
      full_address = NULL,
      previous_work = NULL
    WHERE provider_id = v_provider_id;

    -- The approval result stays; the evidence file and the note go.
    UPDATE public.provider_requirement_fulfillments
    SET evidence_storage_path = NULL, notes = NULL
    WHERE provider_id = v_provider_id
      AND (evidence_storage_path IS NOT NULL OR notes IS NOT NULL);

    UPDATE public.provider_age_group_capabilities
    SET note = NULL
    WHERE provider_id = v_provider_id AND note IS NOT NULL;

    UPDATE public.provider_vacations
    SET reason = NULL
    WHERE provider_id = v_provider_id AND reason IS NOT NULL;

    UPDATE public.availability_exceptions
    SET reason = NULL
    WHERE provider_id = v_provider_id AND reason IS NOT NULL;
$t$),
  (13, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$      bio_ar = '',
$t$,
$t$      bio_ar = '',
      city = NULL,
      governorate = NULL,
$t$),
  (14, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$    relationship_other = NULL
  FROM public.bookings b
$t$,
$t$    relationship = 'other',
    relationship_other = NULL,
    gender = NULL
  FROM public.bookings b
$t$),
  (15, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$  DELETE FROM public.addresses WHERE user_id = p_user_id;
  DELETE FROM public.family_members WHERE customer_id = p_user_id;
$t$,
$t$  -- Elder visits: the readings stay, the free text goes.
  UPDATE public.elder_visit_reports r
  SET
    medications_given = '[]'::jsonb,
    medications_other = NULL,
    notes = NULL
  FROM public.bookings b
  WHERE r.booking_id = b.id
    AND b.customer_id = p_user_id;

  -- The booking row keeps its own copy of two things cleared above: the notes on
  -- children with special needs, and the landmark and floor of an elder visit.
  UPDATE public.bookings
  SET babysitting_details = jsonb_set(babysitting_details, '{special_needs}', '[]'::jsonb)
  WHERE customer_id = p_user_id
    AND babysitting_details ? 'special_needs';

  UPDATE public.bookings
  SET elder_care_details = jsonb_set(elder_care_details, '{address_access}', 'null'::jsonb)
  WHERE customer_id = p_user_id
    AND elder_care_details ? 'address_access';

  -- Notifications sent to other people (the booked provider, a guardian) that
  -- name this person or a family member. Runs before those names are removed.
  DELETE FROM public.notifications n
  WHERE n.user_id <> p_user_id
    AND n.user_id IN (
      SELECT pv.profile_id
      FROM public.bookings b JOIN public.providers pv ON pv.id = b.provider_id
      WHERE b.customer_id = p_user_id
      UNION
      SELECT l.parent_id FROM public.student_parent_links l
      WHERE l.student_id = p_user_id AND l.parent_id IS NOT NULL
    )
    AND (
      n.payload ->> 'student_id' = p_user_id::text
      OR EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.customer_id = p_user_id
          AND (b.id = n.booking_id OR b.id::text = n.payload ->> 'booking_id')
      )
    )
    AND EXISTS (
      SELECT 1
      FROM (
        SELECT v_profile.full_name AS full_name
        UNION ALL
        SELECT fm.full_name FROM public.family_members fm WHERE fm.customer_id = p_user_id
      ) names
      WHERE public.lesson_report_first_name(names.full_name) IS NOT NULL
        AND strpos(
          concat_ws(' ', n.title, n.body, n.title_en, n.title_ar, n.body_en, n.body_ar, n.payload::text),
          public.lesson_report_first_name(names.full_name)
        ) > 0
    );

  -- Their own notifications. The push and email queues go with them (cascade).
  DELETE FROM public.notifications WHERE user_id = p_user_id;

  -- Guardian contacts, both ways: the guardians a student named, and the links
  -- (or open requests) that carry this person's own verified phone or email.
  DELETE FROM public.student_parent_links l
  WHERE l.student_id = p_user_id
     OR l.parent_id = p_user_id
     OR (
       l.parent_id IS NULL
       AND (
         (v_profile.phone_verified
          AND l.requested_parent_phone = public.famy_profile_phone_digits(v_profile.phone))
         OR lower(l.parent_email) = v_confirmed_email
       )
     );

  DELETE FROM public.area_requests WHERE user_id = p_user_id;
  DELETE FROM public.tutor_demand_requests WHERE customer_id = p_user_id;
  DELETE FROM public.customer_education_profiles WHERE customer_id = p_user_id;
  DELETE FROM public.favorites WHERE user_id = p_user_id;
  DELETE FROM public.review_translation_requests WHERE user_id = p_user_id;
  DELETE FROM public.password_setup_authorizations WHERE user_id = p_user_id;
  DELETE FROM public.otp_verifications o
  WHERE v_profile.phone_verified
    AND public.famy_profile_phone_digits(o.phone) = public.famy_profile_phone_digits(v_profile.phone);

  DELETE FROM public.addresses WHERE user_id = p_user_id;
  DELETE FROM public.family_members WHERE customer_id = p_user_id;
$t$),
  (16, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$    phone_verified = false,
    email = NULL,
    avatar_url = NULL,
$t$,
$t$    phone_verified = false,
    phone_verified_at = NULL,
    email = NULL,
    avatar_url = NULL,
    avatar_style = NULL,
    date_of_birth = NULL,
    governorate = NULL,
$t$),
  (17, 'public.anonymize_account(uuid,boolean)', 'account_deletion_storage_paths',
$t$  RETURN jsonb_build_object('storage_paths', v_paths);
END;
$t$,
$t$  PERFORM set_config('famy.account_anonymize', '', true);

  RETURN jsonb_build_object('storage_paths', public.account_deletion_storage_paths(p_user_id));
END;
$t$),

  -- ===== scrub_deleted_auth_identities ======================================
  -- Runs after GoTrue renamed and banned the login. It cleared only the phone and
  -- email; the name, photo and Google/Apple/Facebook account id stayed, and that
  -- account id also kept the social login tied to the banned account.
  (20, 'public.scrub_deleted_auth_identities(uuid)', 'auth.one_time_tokens',
$t$  DELETE FROM auth.identities WHERE user_id = p_user_id AND provider = 'phone';
$t$,
$t$  -- A social identity is keyed by the person's Google, Apple or Facebook id: drop it.
  DELETE FROM auth.identities WHERE user_id = p_user_id AND provider IS DISTINCT FROM 'email';

  -- Sessions hold the IP address and device; the login is banned already.
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id::text;
  IF has_table_privilege(to_regclass('auth.one_time_tokens'), 'DELETE') THEN
    DELETE FROM auth.one_time_tokens WHERE user_id = p_user_id;
  END IF;
  IF has_table_privilege(to_regclass('auth.mfa_factors'), 'DELETE') THEN
    DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  END IF;
  IF has_table_privilege(to_regclass('auth.flow_state'), 'DELETE') THEN
    DELETE FROM auth.flow_state WHERE user_id = p_user_id;
  END IF;
$t$),
  (21, 'public.scrub_deleted_auth_identities(uuid)', 'auth.one_time_tokens',
$t$    identity_data = (COALESCE(identity_data, '{}'::jsonb) - 'phone')
      || jsonb_build_object('email', v_email),
$t$,
$t$    identity_data = jsonb_build_object('sub', p_user_id::text, 'email', v_email),
$t$),
  (22, 'public.scrub_deleted_auth_identities(uuid)', 'auth.one_time_tokens',
$t$    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) - 'phone',
$t$,
$t$    email_change = '',
    phone_change = '',
    raw_user_meta_data = jsonb_strip_nulls(
      jsonb_build_object('signup_role', raw_user_meta_data -> 'signup_role')
    ),
$t$),

  -- ===== tg_audit_changes ===================================================
  -- The deletion's own DELETE and UPDATE statements would copy each removed row
  -- (payout account, certificate, booking notes) into audit_logs, which cannot be
  -- changed later. While an account is being anonymised the entry keeps the table,
  -- the action, the time, and only ids and the status from the row. The actor is
  -- empty (the server runs the deletion); the row ids identify the person.
  (30, 'public.tg_audit_changes()', 'famy.account_anonymize',
$t$  v_old := public.audit_redact_jsonb(v_old, v_deny_keys);
$t$,
$t$  IF COALESCE(current_setting('famy.account_anonymize', true), '') = 'on' THEN
    v_reason := 'self_service_account_deletion';
    v_old := (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(v_old) e WHERE e.key = ANY (v_keep_keys));
    v_new := (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(v_new) e WHERE e.key = ANY (v_keep_keys));
    v_diff := (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(v_diff) e WHERE e.key = ANY (v_keep_keys));
  END IF;

  v_old := public.audit_redact_jsonb(v_old, v_deny_keys);
$t$),
  (31, 'public.tg_audit_changes()', 'famy.account_anonymize',
$t$  v_deny_keys CONSTANT text[] := ARRAY[
$t$,
$t$  v_keep_keys CONSTANT text[] := ARRAY[
    'id', 'booking_id', 'customer_id', 'provider_id', 'user_id', 'student_id', 'parent_id',
    'family_member_id', 'address_id', 'requirement_id', 'recipient_user_id', 'status', 'created_at'
  ];
  v_deny_keys CONSTANT text[] := ARRAY[
$t$),

  -- ===== booking detail locks ===============================================
  -- Still locked for everyone. The one change let through is the exact one
  -- anonymize_account makes, while it runs.
  (40, 'public.tg_lock_booking_children_terms()', 'famy.account_anonymize',
$t$     OR NEW.babysitting_details IS DISTINCT FROM OLD.babysitting_details THEN
$t$,
$t$     OR (NEW.babysitting_details IS DISTINCT FROM OLD.babysitting_details
         AND NOT (COALESCE(current_setting('famy.account_anonymize', true), '') = 'on'
                  AND NEW.babysitting_details
                      = jsonb_set(OLD.babysitting_details, '{special_needs}', '[]'::jsonb))
                  IS TRUE) THEN
$t$),
  (50, 'public.tg_lock_elder_care_booking_terms()', 'famy.account_anonymize',
$t$     OR NEW.elder_care_details IS DISTINCT FROM OLD.elder_care_details THEN
$t$,
$t$     OR (NEW.elder_care_details IS DISTINCT FROM OLD.elder_care_details
         AND NOT (COALESCE(current_setting('famy.account_anonymize', true), '') = 'on'
                  AND NEW.elder_care_details
                      = jsonb_set(OLD.elder_care_details, '{address_access}', 'null'::jsonb))
                  IS TRUE) THEN
$t$),
  -- A past visit must not need a licensed nurse again just to drop its address.
  (60, 'public.tg_elder_care_needs_nursing()', 'famy.account_anonymize',
$t$       AND NEW.elder_care_details IS NOT DISTINCT FROM OLD.elder_care_details THEN
$t$,
$t$       AND (NEW.elder_care_details IS NOT DISTINCT FROM OLD.elder_care_details
            OR (COALESCE(current_setting('famy.account_anonymize', true), '') = 'on'
                AND NEW.elder_care_details
                    = jsonb_set(OLD.elder_care_details, '{address_access}', 'null'::jsonb))) THEN
$t$);

  FOR v_fn, v_done_marker IN
    SELECT p.fn, min(p.done_marker) FROM _account_deletion_patch p GROUP BY p.fn ORDER BY min(p.n)
  LOOP
    v_def := pg_get_functiondef(v_fn::regprocedure);
    CONTINUE WHEN position(v_done_marker IN v_def) > 0;

    FOR v_patch IN SELECT * FROM _account_deletion_patch p WHERE p.fn = v_fn ORDER BY p.n LOOP
      IF (length(v_def) - length(replace(v_def, v_patch.expected, ''))) / length(v_patch.expected) <> 1 THEN
        RAISE EXCEPTION 'complete account deletion: expected text % not found exactly once in %',
          v_patch.n, v_fn;
      END IF;
      v_def := replace(v_def, v_patch.expected, v_patch.replacement);
    END LOOP;

    EXECUTE v_def;
  END LOOP;

  DROP TABLE _account_deletion_patch;
END
$do$;
