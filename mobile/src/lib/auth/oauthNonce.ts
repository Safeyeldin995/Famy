import * as Crypto from "expo-crypto";

/** 32 bytes (256 bits) from the platform's secure random generator. */
const NONCE_BYTES = 32;

/**
 * A fresh nonce for one browser sign-in (oauthPendingSignIn.ts), as 64
 * lowercase hex characters, so it needs no escaping in the redirect URL and
 * matches the "famy://auth/callback**" allowlist entry. Uses expo-crypto
 * getRandomBytes (SecureRandom on Android, SecRandomCopyBytes on iOS), never
 * Math.random.
 */
export function createOAuthNonce(): string {
  const bytes = Crypto.getRandomBytes(NONCE_BYTES);
  if (!bytes || bytes.length !== NONCE_BYTES) throw new Error("OAUTH_NONCE_RANDOM_FAILED");
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}
