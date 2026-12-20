/**
 * Sign in with Apple token lifecycle (issue #509, App Store guideline 5.1.1(v)).
 *
 * - Sign-in: the iOS app sends Apple's one-time authorization code to the
 *   server, which exchanges it for a refresh token and keeps that token in
 *   `public.apple_sign_in_tokens` (service_role only; never returned to clients
 *   and never put in user metadata).
 * - Account deletion: the server revokes the stored token at Apple and deletes
 *   the row. A revoke failure is retried, logged to admin monitoring, and never
 *   blocks the deletion.
 *
 * Secrets come from env only: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY,
 * APPLE_CLIENT_ID (the iOS bundle id the native sheet issues codes for).
 */
import { createPrivateKey, sign } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token";
export const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";
const APPLE_AUDIENCE = "https://appleid.apple.com";
const REQUEST_TIMEOUT_MS = 5_000;
/** Worst case for the revoke: 2 attempts x 5s timeout + 0.5s back-off = 10.5s. */
export const REVOKE_MAX_ATTEMPTS = 2;

export type AppleSignInConfig = {
  teamId: string;
  keyId: string;
  privateKey: string;
  clientId: string;
};

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** The service-role Supabase client (never the user's client). */
export type AppleTokensAdminClient = SupabaseClient<Database>;

type AppleIdentityLike = {
  provider?: string | null;
  id?: string | null;
  provider_id?: string | null;
  identity_data?: Record<string, unknown> | null;
};

export type MonitoringLogger = (input: {
  messageSafe: string;
  contextLabel: string;
  contextRoute: string;
}) => Promise<void>;

/** Reads the Apple key settings, or null while any of them is still empty. */
export function readAppleSignInConfig(
  env: Record<string, string | undefined> = process.env,
): AppleSignInConfig | null {
  const teamId = env.APPLE_TEAM_ID?.trim();
  const keyId = env.APPLE_KEY_ID?.trim();
  const privateKey = env.APPLE_PRIVATE_KEY?.trim().replace(/\\n/g, "\n");
  const clientId = env.APPLE_CLIENT_ID?.trim();
  if (!teamId || !keyId || !privateKey || !clientId) return null;
  return { teamId, keyId, privateKey, clientId };
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

/**
 * Apple's `client_secret`: an ES256 JWT signed with the Sign in with Apple key.
 * Short-lived (5 minutes) because it is minted per request.
 */
export function createAppleClientSecret(
  config: Pick<AppleSignInConfig, "teamId" | "keyId" | "privateKey">,
  clientId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const header = base64url(JSON.stringify({ alg: "ES256", kid: config.keyId, typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      iss: config.teamId,
      iat: nowSeconds,
      exp: nowSeconds + 300,
      aud: APPLE_AUDIENCE,
      sub: clientId,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signature = sign("sha256", Buffer.from(signingInput), {
    key: createPrivateKey(config.privateKey),
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${base64url(signature)}`;
}

/** Reads `sub` from the id_token Apple returned to us over TLS (not from a client). */
export function appleIdTokenSubject(idToken: unknown): string | null {
  if (typeof idToken !== "string") return null;
  const part = idToken.split(".")[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as {
      sub?: unknown;
    };
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

function appleSubjectsForUser(identities: AppleIdentityLike[] | null | undefined): Set<string> {
  const subjects = new Set<string>();
  for (const identity of identities ?? []) {
    if (identity?.provider !== "apple") continue;
    const fromData = identity.identity_data?.sub;
    if (typeof fromData === "string" && fromData) subjects.add(fromData);
    if (identity.provider_id) subjects.add(identity.provider_id);
    if (identity.id) subjects.add(identity.id);
  }
  return subjects;
}

export type CaptureAppleTokenResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | "not_configured"
        | "not_apple_user"
        | "exchange_failed"
        | "identity_mismatch"
        | "store_failed";
    };

/**
 * Exchanges the one-time authorization code for a refresh token and stores it
 * for the signed-in user. The token is never returned.
 */
export async function captureAppleSignInToken(params: {
  admin: AppleTokensAdminClient;
  userId: string;
  authorizationCode: string;
  config?: AppleSignInConfig | null;
  fetchImpl?: FetchLike;
}): Promise<CaptureAppleTokenResult> {
  const config = params.config === undefined ? readAppleSignInConfig() : params.config;
  if (!config) return { ok: false, error: "not_configured" };
  const fetchImpl = params.fetchImpl ?? (fetch as FetchLike);

  const { data: userData, error: userError } = await params.admin.auth.admin.getUserById(
    params.userId,
  );
  if (userError || !userData?.user) return { ok: false, error: "not_apple_user" };
  const subjects = appleSubjectsForUser(
    userData.user.identities as AppleIdentityLike[] | undefined,
  );
  if (subjects.size === 0) return { ok: false, error: "not_apple_user" };

  type AppleTokenResponse = { refresh_token?: unknown; id_token?: unknown };
  let body: AppleTokenResponse | null;
  try {
    const response = await fetchImpl(APPLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: createAppleClientSecret(config, config.clientId),
        code: params.authorizationCode,
        grant_type: "authorization_code",
      }).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`[apple-token] code exchange failed (HTTP ${response.status})`);
      return { ok: false, error: "exchange_failed" };
    }
    body = (await response.json()) as AppleTokenResponse | null;
  } catch {
    console.error("[apple-token] code exchange request failed");
    return { ok: false, error: "exchange_failed" };
  }

  const refreshToken = typeof body?.refresh_token === "string" ? body.refresh_token : "";
  if (!refreshToken) return { ok: false, error: "exchange_failed" };
  // The code must belong to this user's own Apple identity.
  const subject = appleIdTokenSubject(body?.id_token);
  if (!subject || !subjects.has(subject)) return { ok: false, error: "identity_mismatch" };

  const { error: storeError } = await params.admin.from("apple_sign_in_tokens").upsert(
    {
      user_id: params.userId,
      refresh_token: refreshToken,
      client_id: config.clientId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (storeError) {
    console.error("[apple-token] store failed");
    return { ok: false, error: "store_failed" };
  }
  return { ok: true };
}

export type RevokeAppleTokenOutcome = "no_token" | "revoked" | "failed";

async function defaultMonitoringLogger(input: {
  messageSafe: string;
  contextLabel: string;
  contextRoute: string;
}): Promise<void> {
  const { logErrorEvent } = await import("@/lib/error-logging.server");
  await logErrorEvent({ source: "server", ...input });
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Revokes the user's stored Apple refresh token and deletes the row.
 * Never throws. On failure the row is kept (so the revoke can be retried) and
 * the failure is written to admin monitoring (`error_logs`).
 */
export async function revokeAppleTokenForUser(params: {
  admin: AppleTokensAdminClient;
  userId: string;
  config?: AppleSignInConfig | null;
  fetchImpl?: FetchLike;
  logMonitoring?: MonitoringLogger;
  attempts?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<RevokeAppleTokenOutcome> {
  const logMonitoring = params.logMonitoring ?? defaultMonitoringLogger;
  const reportFailure = async (
    reason: string,
    tokenKept = true,
  ): Promise<RevokeAppleTokenOutcome> => {
    console.error(`[apple-token] revoke failed: ${reason}`);
    try {
      await logMonitoring({
        messageSafe: `Apple token revoke failed on account deletion: ${reason}.${tokenKept ? " Token kept for retry." : ""}`,
        contextLabel: "apple_token_revoke_failed",
        contextRoute: "/api/account/delete",
      });
    } catch {
      console.error("[apple-token] monitoring log failed");
    }
    return "failed";
  };

  try {
    const { data: row, error: readError } = await params.admin
      .from("apple_sign_in_tokens")
      .select("refresh_token, client_id")
      .eq("user_id", params.userId)
      .maybeSingle();
    if (readError) return await reportFailure("could not read stored token");
    const refreshToken = typeof row?.refresh_token === "string" ? row.refresh_token : "";
    const clientId = typeof row?.client_id === "string" ? row.client_id : "";
    if (!refreshToken || !clientId) return "no_token";

    const config = params.config === undefined ? readAppleSignInConfig() : params.config;
    if (!config) return await reportFailure("Apple key settings are not configured");

    const fetchImpl = params.fetchImpl ?? (fetch as FetchLike);
    const attempts = Math.max(1, params.attempts ?? REVOKE_MAX_ATTEMPTS);
    const sleep = params.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    let clientSecret: string;
    try {
      clientSecret = createAppleClientSecret(config, clientId);
    } catch {
      return await reportFailure("APPLE_PRIVATE_KEY could not sign the client secret");
    }
    let lastReason = "unknown";
    let revoked = false;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const response = await fetchImpl(APPLE_REVOKE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            token: refreshToken,
            token_type_hint: "refresh_token",
          }).toString(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (response.ok) {
          revoked = true;
          break;
        }
        lastReason = `HTTP ${response.status}`;
        if (!isRetryableStatus(response.status)) break;
      } catch {
        lastReason = "network error";
      }
      if (attempt < attempts) await sleep(500 * attempt);
    }
    if (!revoked) return await reportFailure(lastReason);

    const { error: deleteError } = await params.admin
      .from("apple_sign_in_tokens")
      .delete()
      .eq("user_id", params.userId);
    if (deleteError) {
      // Apple already revoked it; the stale row is harmless but should be seen.
      await reportFailure("revoked at Apple but the stored token row could not be deleted", false);
    }
    return "revoked";
  } catch {
    return await reportFailure("unexpected error");
  }
}
