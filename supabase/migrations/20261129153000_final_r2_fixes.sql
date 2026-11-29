-- Final audit round 2 fixes (#616, #613, #611, #620).
--
-- Every function below is re-derived from its latest definition on main:
--   register_parent_guardian_contact, update_parent_guardian_contact
--     20261125130000_student_parent_links.sql (only definition)
--   claim_parent_guardian_email_send, flag_parent_link_by_token
--     20261129120000_final_r1_money_security.sql
--   first_lesson_guarantee_flagged_tutors
--     20261129120000_final_r1_money_security.sql
--   my_launch_commission, first_lesson_guarantee_status
--     20261128160000_launch_offers.sql (only definition)
-- Changes are marked with the issue number.

-- ===========================================================================
-- #616: a student can no longer flag or rewrite a linked parent
-- ===========================================================================
-- Once the parent is linked on Famy, the student cannot replace the parent's
-- phone or email. Only the parent (in the app: «ده مش ابني» / remove) or an
-- admin changes it. The student can still remove the link openly with
-- revoke_parent_link, which notifies the parent.
CREATE OR REPLACE FUNCTION public.register_parent_guardian_contact(
  p_parent_phone text,
  p_parent_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_digits text;
  v_email text;
  v_age integer;
  v_parent_id uuid;
  v_student_name text;
  v_link_id uuid;
  v_flag_token uuid;
  v_status text;
  v_recent integer;
  v_target_recent integer;
  v_prev public.student_parent_links%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF public.is_admin_account(v_uid) OR NOT public.has_role(v_uid, 'customer') THEN
    RAISE EXCEPTION 'admin_account_restricted' USING ERRCODE = 'P0001';
  END IF;
  v_age := public.booking_online_age_years(v_uid, NULL);
  IF v_age IS NULL OR v_age < 12 THEN
    RAISE EXCEPTION 'Parent guardian contact is only for students aged 12 and above.' USING ERRCODE = '23514';
  END IF;
  IF v_age >= 18 THEN
    RAISE EXCEPTION 'Parent guardian contact is not required for adults.' USING ERRCODE = '23514';
  END IF;

  -- #616: a linked parent is locked for the student.
  IF EXISTS (
    SELECT 1 FROM public.student_parent_links l
    WHERE l.student_id = v_uid AND l.status = 'linked'
  ) THEN
    RAISE EXCEPTION 'parent_link_locked' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::integer INTO v_recent
  FROM public.student_parent_links l
  WHERE l.student_id = v_uid AND l.requested_at > now() - interval '24 hours';
  IF v_recent >= 3 THEN
    RAISE EXCEPTION 'parent_link_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  v_digits := public.famy_profile_phone_digits(p_parent_phone);
  IF v_digits IS NULL OR v_digits !~ '^201[0125][0-9]{8}$' THEN
    RAISE EXCEPTION 'INVALID_PHONE' USING ERRCODE = 'P0001';
  END IF;
  v_email := public.famy_normalize_parent_email(p_parent_email);
  IF NOT public.famy_valid_parent_email(v_email) THEN
    RAISE EXCEPTION 'INVALID_EMAIL' USING ERRCODE = 'P0001';
  END IF;

  -- One phone number can be listed by a few students a day (siblings), not by many.
  SELECT count(*)::integer INTO v_target_recent
  FROM public.student_parent_links l
  WHERE l.requested_parent_phone = v_digits
    AND l.student_id <> v_uid
    AND l.requested_at > now() - interval '24 hours';
  IF v_target_recent >= 5 THEN
    RAISE EXCEPTION 'parent_link_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  v_parent_id := public._student_parent_link_resolve_parent(v_digits, v_uid);
  v_status := CASE WHEN v_parent_id IS NOT NULL THEN 'linked' ELSE 'notified' END;

  SELECT * INTO v_prev
  FROM public.student_parent_links
  WHERE student_id = v_uid AND status IN ('notified', 'linked', 'flagged_not_my_child')
  ORDER BY requested_at DESC
  LIMIT 1
  FOR UPDATE;

  UPDATE public.student_parent_links
  SET status = 'revoked', decided_at = now(), revoked_by = 'student'
  WHERE student_id = v_uid AND status IN ('notified', 'linked', 'flagged_not_my_child');

  -- A linked parent who is being replaced by someone else is told, never dropped silently.
  -- (Unreachable for 'linked' since #616, kept so the rule survives any future change.)
  IF v_prev.id IS NOT NULL
     AND v_prev.status = 'linked'
     AND v_prev.parent_id IS NOT NULL
     AND v_prev.parent_id IS DISTINCT FROM v_parent_id THEN
    PERFORM public._student_parent_link_notify_removed(v_prev.parent_id, v_prev.id, v_uid);
  END IF;

  INSERT INTO public.student_parent_links (
    student_id, parent_id, requested_parent_phone, parent_email, status
  ) VALUES (
    v_uid,
    v_parent_id,
    v_digits,
    v_email,
    v_status
  )
  RETURNING id, flag_token INTO v_link_id, v_flag_token;

  SELECT left(COALESCE(NULLIF(btrim(full_name), ''), 'Student'), 40)
    INTO v_student_name
  FROM public.profiles WHERE id = v_uid;

  IF v_parent_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link
    ) VALUES (
      v_parent_id,
      'student_parent_linked',
      'system',
      v_student_name || ' added you as guardian on Famy',
      'Acknowledge or flag if this is not your child',
      v_student_name || ' added you as guardian on Famy',
      v_student_name || ' ضافك كولي أمر على فامي',
      'Acknowledge or flag if this is not your child',
      'تمام أو اختار «ده مش ابني» لو الطالب مش ابنك',
      jsonb_build_object('link_id', v_link_id, 'student_id', v_uid, 'student_name', v_student_name),
      '/student-parent-link?linkId=' || v_link_id::text
    );
  END IF;

  -- Same answer whether or not the phone belongs to a Famy account: the form must not
  -- tell a student who is on Famy.
  RETURN jsonb_build_object('link_id', v_link_id);
END;
$$;
REVOKE ALL ON FUNCTION public.register_parent_guardian_contact(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_parent_guardian_contact(text, text) TO authenticated;

-- Unchanged apart from the comment: it goes through register_parent_guardian_contact,
-- which now refuses a linked parent (#616).
CREATE OR REPLACE FUNCTION public.update_parent_guardian_contact(
  p_parent_phone text,
  p_parent_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_age integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  v_age := public.booking_online_age_years(v_uid, NULL);
  IF v_age IS NULL OR v_age >= 18 THEN
    RAISE EXCEPTION 'Only students under 18 may update guardian contact.' USING ERRCODE = '23514';
  END IF;
  RETURN public.register_parent_guardian_contact(p_parent_phone, p_parent_email);
END;
$$;
REVOKE ALL ON FUNCTION public.update_parent_guardian_contact(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_parent_guardian_contact(text, text) TO authenticated;

-- A linked parent is on Famy and decides in the app, so no email (and no
-- token) is sent for a linked link (#616). The claim answers "nothing to send".
CREATE OR REPLACE FUNCTION public.claim_parent_guardian_email_send(p_link_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_link public.student_parent_links%ROWTYPE;
  v_student_name text;
  v_student_count integer;
  v_email_count integer;
  v_send_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_link_id IS NULL THEN
    SELECT * INTO v_link
    FROM public.student_parent_links
    WHERE student_id = v_uid AND status IN ('notified', 'linked', 'flagged_not_my_child')
    ORDER BY requested_at DESC
    LIMIT 1
    FOR UPDATE;
  ELSE
    SELECT * INTO v_link
    FROM public.student_parent_links
    WHERE id = p_link_id AND student_id = v_uid
    FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Guardian link not found.' USING ERRCODE = 'P0002';
  END IF;

  -- #616: the parent is on Famy; nothing to email.
  IF v_link.status = 'linked' THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'skipped', 'linked',
      'link_id', v_link.id
    );
  END IF;

  SELECT count(*)::integer INTO v_student_count
  FROM public.parent_guardian_email_sends
  WHERE student_id = v_uid AND sent_at > now() - interval '24 hours';
  IF v_student_count >= 3 THEN
    RAISE EXCEPTION 'parent_guardian_email_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::integer INTO v_email_count
  FROM public.parent_guardian_email_sends
  WHERE lower(parent_email) = lower(v_link.parent_email)
    AND sent_at > now() - interval '24 hours';
  IF v_email_count >= 3 THEN
    RAISE EXCEPTION 'parent_guardian_email_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.parent_guardian_email_sends
    WHERE link_id = v_link.id AND sent_at > now() - interval '1 hour'
  ) THEN
    SELECT COALESCE(full_name, '') INTO v_student_name FROM public.profiles WHERE id = v_uid;
    -- #597: no flag_token for the student.
    RETURN jsonb_build_object(
      'deduplicated', true,
      'link_id', v_link.id,
      'parent_email', v_link.parent_email,
      'student_name', v_student_name
    );
  END IF;

  INSERT INTO public.parent_guardian_email_sends (student_id, parent_email, link_id)
  VALUES (v_uid, v_link.parent_email, v_link.id)
  RETURNING id INTO v_send_id;

  SELECT COALESCE(full_name, '') INTO v_student_name FROM public.profiles WHERE id = v_uid;
  -- #597: no flag_token for the student.
  RETURN jsonb_build_object(
    'deduplicated', false,
    'send_id', v_send_id,
    'link_id', v_link.id,
    'parent_email', v_link.parent_email,
    'student_name', v_student_name
  );
END;
$$;
REVOKE ALL ON FUNCTION public.claim_parent_guardian_email_send(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_parent_guardian_email_send(uuid) TO authenticated, service_role;

-- #616: the emailed token only works for a parent who is not on Famy yet
-- ('notified'). A linked parent flags in the app (parent_flag_not_my_child).
CREATE OR REPLACE FUNCTION public.flag_parent_link_by_token(p_flag_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.student_parent_links%ROWTYPE;
BEGIN
  IF p_flag_token IS NULL THEN
    RAISE EXCEPTION 'Invalid token.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_link FROM public.student_parent_links WHERE flag_token = p_flag_token FOR UPDATE;
  -- #616: 'linked' is no longer accepted. Same error as an unknown token.
  IF NOT FOUND OR v_link.status <> 'notified' THEN
    RAISE EXCEPTION 'Link not found.' USING ERRCODE = 'P0002';
  END IF;
  -- #597: same error as an unknown token, so it reveals nothing.
  IF NOT EXISTS (
    SELECT 1 FROM public.parent_guardian_email_sends s
    WHERE s.link_id = v_link.id
      AND s.sent_at > now() - interval '30 days'
  ) THEN
    RAISE EXCEPTION 'Link not found.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.student_parent_links
  SET status = 'flagged_not_my_child', decided_at = now()
  WHERE id = v_link.id;
  RETURN jsonb_build_object('link_id', v_link.id, 'status', 'flagged_not_my_child');
END;
$$;
REVOKE ALL ON FUNCTION public.flag_parent_link_by_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.flag_parent_link_by_token(uuid) TO anon, authenticated, service_role;

-- ===========================================================================
-- #613: admin can clear a guarantee-flagged tutor
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.first_lesson_guarantee_flag_clears (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  claims_at_clear integer NOT NULL CHECK (claims_at_clear >= 0),
  note text NOT NULL CHECK (length(btrim(note)) >= 3),
  cleared_by uuid NOT NULL REFERENCES auth.users(id),
  cleared_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS first_lesson_guarantee_flag_clears_provider_idx
  ON public.first_lesson_guarantee_flag_clears (provider_id, cleared_at DESC);
CREATE INDEX IF NOT EXISTS first_lesson_guarantee_flag_clears_cleared_by_idx
  ON public.first_lesson_guarantee_flag_clears (cleared_by);
ALTER TABLE public.first_lesson_guarantee_flag_clears ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.first_lesson_guarantee_flag_clears FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.first_lesson_guarantee_flag_clears TO service_role;

-- A cleared tutor comes back only when new claims arrive after the clear.
CREATE OR REPLACE FUNCTION public.first_lesson_guarantee_flagged_tutors()
RETURNS TABLE (provider_id uuid, first_lessons integer, claims integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH cfg AS (
    SELECT
      COALESCE(NULLIF(s.value->>'tutor_flag_ratio', '')::numeric, 0.3) AS ratio,
      COALESCE(NULLIF(s.value->>'tutor_flag_min_first_lessons', '')::int, 5) AS min_first,
      COALESCE(s.value->'category_slugs', '[]'::jsonb) AS slugs
    FROM (SELECT (SELECT value FROM public.settings WHERE key = 'first_lesson_guarantee') AS value) s
  ),
  firsts AS (
    SELECT b.provider_id, count(DISTINCT (b.customer_id, b.family_member_id))::int AS first_lessons
    FROM public.bookings b
    JOIN public.services sv ON sv.id = b.service_id
    JOIN public.categories c ON c.id = sv.category_id
    CROSS JOIN cfg
    WHERE b.status = 'completed'
      AND cfg.slugs ? c.slug
    GROUP BY b.provider_id
  ),
  claims AS (
    SELECT g.provider_id, count(*)::int AS claims
    FROM public.first_lesson_guarantee_claims g
    WHERE g.status IN ('claimed', 'reversed', 'pending_review')
    GROUP BY g.provider_id
  )
  SELECT f.provider_id, f.first_lessons, c.claims
  FROM firsts f
  JOIN claims c ON c.provider_id = f.provider_id
  CROSS JOIN cfg
  -- #613: the latest clear by an admin.
  LEFT JOIN LATERAL (
    SELECT fc.claims_at_clear
    FROM public.first_lesson_guarantee_flag_clears fc
    WHERE fc.provider_id = f.provider_id
    ORDER BY fc.cleared_at DESC
    LIMIT 1
  ) lc ON true
  WHERE f.first_lessons >= cfg.min_first
    AND c.claims::numeric / f.first_lessons > cfg.ratio
    AND (lc.claims_at_clear IS NULL OR c.claims > lc.claims_at_clear);
$$;
REVOKE ALL ON FUNCTION public.first_lesson_guarantee_flagged_tutors() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.first_lesson_guarantee_flagged_tutors() TO service_role;

CREATE OR REPLACE FUNCTION public.admin_clear_guarantee_tutor_flag(p_provider_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_note text := btrim(COALESCE(p_note, ''));
  v_flag record;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin required.' USING ERRCODE = '42501';
  END IF;
  IF length(v_note) < 3 THEN
    RAISE EXCEPTION 'GUARANTEE_FLAG_NOTE_REQUIRED' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_flag
  FROM public.first_lesson_guarantee_flagged_tutors() f
  WHERE f.provider_id = p_provider_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GUARANTEE_FLAG_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.first_lesson_guarantee_flag_clears (provider_id, claims_at_clear, note, cleared_by)
  VALUES (p_provider_id, v_flag.claims, left(v_note, 500), v_admin);

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity, entity_id, reason, old_values, new_values
  ) VALUES (
    v_admin, 'admin', 'clear_guarantee_tutor_flag', 'providers', p_provider_id, left(v_note, 500),
    jsonb_build_object('claims', v_flag.claims, 'first_lessons', v_flag.first_lessons),
    jsonb_build_object('flag', 'cleared')
  );

  RETURN jsonb_build_object('provider_id', p_provider_id, 'cleared', true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_clear_guarantee_tutor_flag(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_clear_guarantee_tutor_flag(uuid, text) TO authenticated;

-- ===========================================================================
-- #611: the launch-commission banner ignores switched-off sections
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.my_launch_commission()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider uuid;
  v_cfg jsonb;
  v_billing jsonb;
  v_win record;
  v_regular_in numeric;
  v_regular_on numeric;
  v_launch_in numeric;
  v_launch_on numeric;
  v_active_slugs jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT p.id INTO v_provider FROM public.providers p WHERE p.profile_id = v_uid;
  IF v_provider IS NULL THEN
    RETURN jsonb_build_object('active', false);
  END IF;

  SELECT * INTO v_win FROM public.launch_commission_window(v_provider);
  IF v_win.starts_at IS NULL OR now() < v_win.starts_at OR now() >= v_win.ends_at THEN
    RETURN jsonb_build_object('active', false);
  END IF;

  SELECT s.value INTO v_cfg FROM public.settings s WHERE s.key = 'launch_commission';
  SELECT s.value INTO v_billing FROM public.settings s WHERE s.key = 'billing';

  -- #611: only sections that are switched on count; the setting keeps its list.
  SELECT COALESCE(jsonb_agg(c.slug ORDER BY c.slug), '[]'::jsonb) INTO v_active_slugs
  FROM public.categories c
  WHERE c.is_active
    AND (v_cfg->'category_slugs') ? c.slug;

  -- Only tutors offering a covered, switched-on section (e.g. not a babysitter) see it.
  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_services ps
    JOIN public.services sv ON sv.id = ps.service_id
    JOIN public.categories c ON c.id = sv.category_id
    WHERE ps.provider_id = v_provider
      AND ps.status = 'approved'
      AND c.is_active
      AND v_active_slugs ? c.slug
  ) THEN
    RETURN jsonb_build_object('active', false);
  END IF;
  v_regular_in := NULLIF(v_billing->>'commission_percent', '')::numeric;
  v_regular_on := COALESCE(NULLIF(v_billing->>'commission_percent_online', '')::numeric, v_regular_in);
  -- A mode counts only when it has both a launch and a regular rate and the
  -- launch rate is lower (LEAST would ignore a null, so compare explicitly).
  v_launch_in := NULLIF(v_cfg->>'percent_in_person', '')::numeric;
  v_launch_on := NULLIF(v_cfg->>'percent_online', '')::numeric;
  IF v_launch_in IS NULL OR v_regular_in IS NULL OR v_launch_in >= v_regular_in THEN
    v_launch_in := NULL;
  END IF;
  IF v_launch_on IS NULL OR v_regular_on IS NULL OR v_launch_on >= v_regular_on THEN
    v_launch_on := NULL;
  END IF;

  IF v_launch_in IS NULL AND v_launch_on IS NULL THEN
    RETURN jsonb_build_object('active', false);
  END IF;

  RETURN jsonb_build_object(
    'active', true,
    'starts_at', v_win.starts_at,
    'ends_at', v_win.ends_at,
    'percent_in_person', v_launch_in,
    'percent_online', v_launch_on,
    'regular_in_person', v_regular_in,
    'regular_online', v_regular_on,
    'category_slugs', v_active_slugs
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_launch_commission() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_launch_commission() TO authenticated;

-- ===========================================================================
-- #620 (9): the old InstaPay receiver row. Nothing reads it since
-- 20260714120000_configurable_payment_methods.sql moved the value to
-- payment_methods.public_config; drop it so nobody edits the wrong place.
-- ===========================================================================
DELETE FROM public.settings WHERE key = 'instapay_receiver';

-- ===========================================================================
-- #620 (3): the customer's confirm step says whether the refund is instant or
-- goes to review. first_lesson_guarantee_terms already computes it.
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.first_lesson_guarantee_status(p_booking_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_customer uuid;
  v_terms jsonb;
  v_claim public.first_lesson_guarantee_claims%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT b.customer_id INTO v_customer FROM public.bookings b WHERE b.id = p_booking_id;
  IF v_customer IS NULL OR (v_customer <> v_uid AND NOT public.has_role(v_uid, 'admin')) THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = 'P0002';
  END IF;

  v_terms := public.first_lesson_guarantee_terms(p_booking_id);
  SELECT * INTO v_claim FROM public.first_lesson_guarantee_claims g WHERE g.booking_id = p_booking_id;

  RETURN jsonb_build_object(
    'eligible', (v_terms->>'eligible')::boolean,
    'blocked', v_terms->>'blocked',
    'amount', (v_terms->>'amount')::numeric,
    'expires_at', v_terms->'expires_at',
    -- #620: true when a claim now would wait for the team instead of paying at once.
    'needs_review', COALESCE((v_terms->>'needs_review')::boolean, false),
    'claim', CASE WHEN v_claim.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_claim.id,
      'amount', v_claim.amount,
      'status', v_claim.status,
      'created_at', v_claim.created_at,
      'reversed_at', v_claim.reversed_at
    ) END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.first_lesson_guarantee_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.first_lesson_guarantee_status(uuid) TO authenticated;
