-- Remove every pre-launch test account from Production except the admin
-- (4c2865ad-edf8-49c0-9ab3-d13c855a648d), approved by the Product Owner on 2026-12-22.
-- These are the Product Owner's own and family test accounts (7 customers, 2 providers).
-- Wallet test balances are forfeited (pre-launch test money, PO approved).
--
-- Same path as in-app account deletion (src/lib/account/accountDeletion.server.ts):
--   1. anonymize_account(): keeps booking, payment and audit history, wipes personal data.
--      It raises (and this whole migration rolls back) if an account has an active booking
--      or owes Famy money, so nothing is ever half-deleted.
--   2. Provider credentials (certificates, education, work experience) are removed too;
--      anonymize_account does not cover these tables yet.
--   3. The auth user is detached: synthetic email, phone released, password rotated,
--      banned for 100 years, sessions and refresh tokens revoked.
--   4. scrub_deleted_auth_identities() frees the phone and email for a new signup, and
--      the Google/Facebook links are dropped so those logins can create a new account.
-- Storage files (avatars, provider documents, certificates) cannot be removed from SQL;
-- their paths are printed as NOTICEs and must be removed through the Storage API.
--
-- Idempotent and a no-op on CI/test databases, where none of these ids exist.

DO $$
DECLARE
  v_id uuid;
  v_provider_id uuid;
  v_result jsonb;
BEGIN
  -- Run as the service role, exactly like in-app deletion; booking triggers skip
  -- customer checks for service_role.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOREACH v_id IN ARRAY ARRAY[
    'a4625e9b-0b94-458e-93e3-feaa21830d8e'::uuid,
    'd9e8f7a6-1b2c-4d3e-8f90-a1b2c3d4e5f6'::uuid,
    'b80f6deb-fad9-47d5-b4d7-8b79df3ba0d7'::uuid,
    '3aa63d8d-a0da-47ad-bbf9-b970b6be8161'::uuid,
    '77a412a0-76fd-4f46-ab61-7ddabb36509e'::uuid,
    'b97acda0-1fca-484f-88ea-849c7de57471'::uuid,
    'a9cebb84-47a2-411c-8419-2cf1e4193df2'::uuid,
    '6523936f-92d9-4da0-bc94-c8c80143033c'::uuid,
    'e77f978f-7f5b-4d5e-b8a3-e7b570cf300e'::uuid
  ]
  LOOP
    IF v_id = '4c2865ad-edf8-49c0-9ab3-d13c855a648d'::uuid THEN
      RAISE EXCEPTION 'refusing to delete the admin account';
    END IF;

    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_id) THEN
      v_result := public.anonymize_account(v_id, true);

      IF jsonb_array_length(COALESCE(v_result -> 'storage_paths', '[]'::jsonb)) > 0 THEN
        RAISE NOTICE 'remove_prelaunch_accounts storage_paths %: %', v_id, v_result -> 'storage_paths';
      END IF;

      SELECT id INTO v_provider_id FROM public.providers WHERE profile_id = v_id LIMIT 1;
      IF v_provider_id IS NOT NULL THEN
        SELECT jsonb_agg(jsonb_build_object('bucket', 'provider-credentials', 'path', f.path))
          INTO v_result
          FROM (
            SELECT file_path AS path FROM public.provider_certificates WHERE provider_id = v_provider_id
            UNION
            SELECT proof_path FROM public.provider_education
             WHERE provider_id = v_provider_id AND proof_path IS NOT NULL AND btrim(proof_path) <> ''
          ) f;
        IF v_result IS NOT NULL THEN
          RAISE NOTICE 'remove_prelaunch_accounts storage_paths %: %', v_id, v_result;
        END IF;

        DELETE FROM public.provider_certificates WHERE provider_id = v_provider_id;
        DELETE FROM public.provider_education WHERE provider_id = v_provider_id;
        DELETE FROM public.provider_work_experience WHERE provider_id = v_provider_id;
      END IF;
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

      -- A social identity is keyed by the provider's account id; leaving it would make
      -- that Google/Facebook login sign in to this banned account instead of a new one.
      DELETE FROM auth.identities WHERE user_id = v_id AND provider NOT IN ('email', 'phone');

      IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_id AND deleted_at IS NOT NULL) THEN
        PERFORM public.scrub_deleted_auth_identities(v_id);
      END IF;
    END IF;
  END LOOP;
END
$$;
