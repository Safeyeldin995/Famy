-- Remove two leftover test accounts from Production, approved by the Product Owner on 2026-12-09.
-- Uses the same path as in-app account deletion: anonymize_account() keeps booking and payment
-- history, then the auth user is detached (email/phone released, password rotated, banned).
-- Wallet test balances are forfeited (pre-launch test money, PO approved).
-- Idempotent: anonymize_account returns early for already-deleted profiles.

DO $$
DECLARE
  v_id uuid;
BEGIN
  -- Run as the service role, exactly like in-app deletion (accountDeletion.server.ts uses the
  -- service-role client); booking triggers skip customer checks for service_role.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOREACH v_id IN ARRAY ARRAY[
    '7063b8b8-648e-4893-8ed2-7815996d27ef'::uuid,
    'e862e1c7-7190-4fd2-9ca4-22517da43627'::uuid
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_id) THEN
      PERFORM public.anonymize_account(v_id, true);
    END IF;

    -- Only touch auth when the account exists (it does not in CI/test databases,
    -- where auth.sessions or pgcrypto may be missing; PL/pgSQL plans lazily).
    IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_id) THEN
    UPDATE auth.users
    SET email = 'deleted-' || v_id::text || '@famio.local',
        phone = NULL,
        encrypted_password = extensions.crypt(gen_random_uuid()::text || gen_random_uuid()::text, extensions.gen_salt('bf')),
        banned_until = now() + interval '100 years',
        email_confirmed_at = COALESCE(email_confirmed_at, now()),
        updated_at = now()
    WHERE id = v_id;

    DELETE FROM auth.sessions WHERE user_id = v_id;
    DELETE FROM auth.refresh_tokens WHERE user_id = v_id::text;
    END IF;
  END LOOP;
END
$$;
