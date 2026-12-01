/**
 * The throwaway CI stack (qa/local-ci): a production build served on the CI
 * runner against `supabase start` on loopback. It has no SMS provider, so the
 * mock OTP provider is allowed there and nowhere else.
 *
 * Both conditions must hold. A hosted deployment cannot match: its Supabase URL
 * is never a loopback address, whatever FAMY_ENV says.
 */
const LOOPBACK_SUPABASE_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/?$/;

export function isLocalCiLoopbackRuntime(env: Record<string, string | undefined> = process.env): boolean {
  if (env.FAMY_ENV?.trim() !== "local-ci") return false;
  const url = env.SUPABASE_URL?.trim() ?? "";
  return LOOPBACK_SUPABASE_URL_RE.test(url);
}
