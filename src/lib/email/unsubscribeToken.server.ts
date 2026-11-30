import { createHmac, timingSafeEqual } from "crypto";

/**
 * One-click unsubscribe tokens for notification emails (RFC 8058).
 *
 * A token names one user and is signed with a key derived from
 * AUTH_INTENT_SECRET, so no new secret is needed and the server secret itself
 * never appears in a link. Tokens do not expire: an unsubscribe link in an old
 * email must keep working. The only thing a token can do is turn that user's
 * notification emails off.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_LABEL = "famy-email-unsubscribe-v1";

function derivedKey(secret: string): Buffer {
  return createHmac("sha256", secret).update(KEY_LABEL).digest();
}

function sign(userId: string, secret: string): string {
  return createHmac("sha256", derivedKey(secret))
    .update(`unsubscribe:${userId.toLowerCase()}`)
    .digest("base64url");
}

function readSecret(env: NodeJS.ProcessEnv): string | null {
  const secret = env.AUTH_INTENT_SECRET?.trim();
  return secret ? secret : null;
}

/** Returns null when the server has no secret, so emails go out without the header. */
export function createUnsubscribeToken(
  userId: string,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const secret = readSecret(env);
  if (!secret || !UUID_RE.test(userId)) return null;
  return `${userId.toLowerCase()}.${sign(userId, secret)}`;
}

/** Returns the user id for a valid token, otherwise null. */
export function verifyUnsubscribeToken(
  token: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const secret = readSecret(env);
  if (!secret || !token || token.length > 200) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const userId = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!UUID_RE.test(userId) || !signature) return null;
  const expected = sign(userId, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return userId.toLowerCase();
}

export function unsubscribeUrl(siteOrigin: string, token: string): string {
  return `${siteOrigin.replace(/\/+$/, "")}/api/notifications/unsubscribe?token=${encodeURIComponent(token)}`;
}
