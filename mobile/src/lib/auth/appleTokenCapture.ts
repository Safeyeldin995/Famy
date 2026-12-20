/**
 * Sign in with Apple (iOS): hand Apple's one-time authorization code to the
 * website server, which exchanges it for a refresh token and keeps it
 * server-side so account deletion can revoke it (issue #509, App Store 5.1.1(v)).
 * The app never sees or stores the refresh token.
 *
 * Best effort: sign-in must not fail or wait if this call fails or stalls, so
 * it never throws and gives up after a timeout.
 */
export const APPLE_CODE_CAPTURE_TIMEOUT_MS = 8_000;

type CaptureParams = {
  authorizationCode: string | null | undefined;
  accessToken: string | null | undefined;
  webOrigin: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export async function sendAppleAuthorizationCode(params: CaptureParams): Promise<boolean> {
  const code = params.authorizationCode?.trim();
  if (!code || !params.accessToken) return false;
  const fetchImpl = params.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    params.timeoutMs ?? APPLE_CODE_CAPTURE_TIMEOUT_MS,
  );
  try {
    const response = await fetchImpl(
      `${params.webOrigin.replace(/\/$/, "")}/api/mobile/apple-token`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ authorizationCode: code }),
        signal: controller.signal,
      },
    );
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Starts the capture in the background and returns at once, so sign-in never
 * waits on it. Called right after the Supabase session exists, well inside
 * the ~5 minute life of Apple's authorization code.
 */
export function startAppleAuthorizationCodeCapture(params: CaptureParams): void {
  void sendAppleAuthorizationCode(params).catch(() => false);
}
