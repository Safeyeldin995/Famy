-- A deleted account must release its phone and its synthetic email
-- (phone-<digits>@famio.local) so the same number can sign up again.
-- GoTrue's admin API cannot clear auth.users.phone (an empty value means "no
-- change"), so the scrub function does it in SQL. Deleted accounts stay banned.

CREATE OR REPLACE FUNCTION public.scrub_deleted_auth_identities(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := 'deleted-' || p_user_id::text || '@famio.local';
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'invalid_user' USING ERRCODE = '22023';
  END IF;

  -- Only ever touch accounts that have already been deleted.
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_user_id AND deleted_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'account_not_deleted' USING ERRCODE = '42501';
  END IF;

  -- A phone identity is keyed by the phone number: drop it.
  DELETE FROM auth.identities WHERE user_id = p_user_id AND provider = 'phone';

  UPDATE auth.identities
  SET
    identity_data = (COALESCE(identity_data, '{}'::jsonb) - 'phone')
      || jsonb_build_object('email', v_email),
    provider_id = CASE WHEN provider = 'email' THEN v_email ELSE provider_id END,
    updated_at = now()
  WHERE user_id = p_user_id;

  UPDATE auth.users
  SET
    email = v_email,
    phone = NULL,
    phone_confirmed_at = NULL,
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) - 'phone',
    updated_at = now()
  WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.scrub_deleted_auth_identities(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.scrub_deleted_auth_identities(uuid) TO service_role;

-- One-time backfill for accounts deleted before this fix. Deleted accounts only.
SELECT public.scrub_deleted_auth_identities(p.id)
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
WHERE p.deleted_at IS NOT NULL;
