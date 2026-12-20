/**
 * Sign in with Apple (iOS): hand Apple's one-time authorization code to the
 * website server, which exchanges it for a refresh token and keeps it
 * server-side so account deletion can revoke it (issue #509, App Store 5.1.1(v)).
 * The app never sees or stores the refresh token.
 *
 * Best effort: sign-in must not fail if this call fails, so it never throws.
 */
export async function sendAppleAuthorizationCode(params: {
  authorizationCode: string | null | undefined;
  accessToken: string | null | undefined;
  webOrigin: string;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const code = params.authorizationCode?.trim();
  if (!code || !params.accessToken) return false;
  const fetchImpl = params.fetchImpl ?? fetch;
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
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}
