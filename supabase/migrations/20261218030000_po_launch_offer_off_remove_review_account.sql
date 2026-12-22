-- Two Product Owner decisions (17 Dec 2026). Data only, no schema change. Safe to re-run.

-- ---------------------------------------------------------------------------
-- 1) Turn off the lower commission for new tutors (launch_commission) now.
-- ---------------------------------------------------------------------------
-- PO decision: stop the offer now instead of extending it to the official launch,
-- and keep it easy to switch back on from admin (Settings > Money > the lower
-- commission card). Only "enabled" changes; rates, days, start and sections stay,
-- so switching it back on from admin restores the same offer.
--
-- This is the same row state the admin switch writes (the admin screen upserts the
-- same object with enabled = false; updated_at is not touched by that path either).
-- trg_validate_launch_offer_settings validates it and trg_audit_settings records it
-- in audit_logs, with the reason below. Nothing else listens to this key: the
-- per-provider window (launch_commission_window) is computed from the setting on
-- every call, so new bookings and the provider banner (my_launch_commission) stop
-- using the offer at once. No provider notification is sent by the admin path, so
-- none is sent here.
--
-- Existing bookings keep the commission they were booked with: it is snapshotted
-- by BEFORE INSERT triggers on bookings (tg_validate_booking_service, then
-- tg_apply_launch_commission) and locked after creation by
-- tg_validate_booking_transition and tg_lock_commission_regular_percent.
DO $$
BEGIN
  PERFORM set_config('app.audit_reason', 'PO decision: launch commission offer turned off', true);

  UPDATE public.settings
     SET value = jsonb_set(value, '{enabled}', 'false'::jsonb)
   WHERE key = 'launch_commission'
     AND jsonb_typeof(value) = 'object'
     AND value->'enabled' IS DISTINCT FROM 'false'::jsonb;

  PERFORM set_config('app.audit_reason', '', true);
END
$$;

-- ---------------------------------------------------------------------------
-- 2) Hard-delete one leftover review account.
-- ---------------------------------------------------------------------------
-- PO decision: delete this throwaway review account, already anonymised by the
-- in-app account deletion. Only this exact id is ever touched. No-op when it is
-- gone (and on fresh or test databases, where it never existed).
--
-- Deleting auth.users cascades to profiles, user_roles and the auth.* rows. Before
-- that, every foreign key to auth.users(id) or public.profiles(id) is checked for
-- rows of this account. Rows outside the small list of personal tables below (for
-- example money, ledger, booking or audit rows), or audit_logs rows that name the
-- account, mean the delete is skipped with a NOTICE and nothing is changed: money
-- and audit history are never deleted or rewritten here.
DO $$
DECLARE
  c_user CONSTANT uuid := '7063b8b8-648e-4893-8ed2-7815996d27ef';
  -- Personal rows that may go with the account (ON DELETE CASCADE).
  c_cascade_ok CONSTANT text[] := ARRAY[
    'public.profiles',
    'public.user_roles',
    'public.notification_preferences',
    'public.push_subscriptions',
    'public.device_push_tokens',
    'public.notifications'
  ];
  r record;
  v_count bigint;
  v_blockers text[] := ARRAY[]::text[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = c_user) THEN
    RAISE NOTICE 'review account %: already gone, nothing to delete', c_user;
    RETURN;
  END IF;

  -- Only an account the in-app deletion already anonymised.
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = c_user AND deleted_at IS NULL) THEN
    RAISE NOTICE 'review account %: profile is not anonymised, skipped', c_user;
    RETURN;
  END IF;

  FOR r IN
    SELECT format('%I.%I', n.nspname, t.relname) AS tbl, n.nspname AS schema_name, a.attname AS col
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f'
       AND c.confrelid IN ('auth.users'::regclass, 'public.profiles'::regclass)
       AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', r.tbl, r.col) INTO v_count USING c_user;
    IF v_count > 0
       AND r.schema_name <> 'auth'
       AND NOT (r.tbl = ANY (c_cascade_ok)) THEN
      v_blockers := v_blockers || format('%s.%s=%s', r.tbl, r.col, v_count);
    END IF;
  END LOOP;

  -- Audit history that names the account without a foreign key.
  SELECT count(*) INTO v_count FROM public.audit_logs WHERE entity_id = c_user;
  IF v_count > 0 THEN
    v_blockers := v_blockers || format('public.audit_logs.entity_id=%s', v_count);
  END IF;

  IF cardinality(v_blockers) > 0 THEN
    RAISE NOTICE 'review account %: kept, referenced by %', c_user, array_to_string(v_blockers, ', ');
    RETURN;
  END IF;

  DELETE FROM auth.users WHERE id = c_user;
  RAISE NOTICE 'review account %: deleted', c_user;
END
$$;
