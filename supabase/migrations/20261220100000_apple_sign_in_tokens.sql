-- Issue #509 (App Store guideline 5.1.1(v)): keep the Sign in with Apple
-- refresh token server-side so account deletion can revoke it at Apple.
--
-- Private table: RLS on with no policies, and no privileges for PUBLIC, anon
-- or authenticated (this also undoes Supabase's default table grants). Only
-- service_role (the website server) reads or writes it. The token is never
-- returned to a client and never stored in user metadata.

CREATE TABLE IF NOT EXISTS public.apple_sign_in_tokens (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  refresh_token text NOT NULL,
  -- The Apple client the token was issued for (the iOS bundle id); revoke must use the same one.
  client_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT apple_sign_in_tokens_refresh_token_len CHECK (char_length(refresh_token) BETWEEN 1 AND 2048),
  CONSTRAINT apple_sign_in_tokens_client_id_len CHECK (char_length(client_id) BETWEEN 1 AND 255)
);

ALTER TABLE public.apple_sign_in_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.apple_sign_in_tokens FROM PUBLIC;
REVOKE ALL ON TABLE public.apple_sign_in_tokens FROM anon;
REVOKE ALL ON TABLE public.apple_sign_in_tokens FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.apple_sign_in_tokens TO service_role;

COMMENT ON TABLE public.apple_sign_in_tokens IS
  'Sign in with Apple refresh tokens, revoked at Apple on account deletion (issue #509). service_role only.';
