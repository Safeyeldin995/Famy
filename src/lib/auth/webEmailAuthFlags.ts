import { parseTruthyFlag } from "./emailAuthFlags.shared";

type WebEmailAuthEnv = {
  VITE_EMAIL_AUTH_ENABLED?: string;
  VITE_SUPABASE_URL?: string;
  PROD?: boolean;
};

/** Local CI builds point the client at a loopback Supabase URL; enable email auth there. */
export function webEmailAuthLoopbackProdBuild(env: WebEmailAuthEnv): boolean {
  if (!env.PROD) return false;
  const url = env.VITE_SUPABASE_URL?.trim();
  if (!url) return false;
  try {
    const { hostname, protocol } = new URL(url);
    return protocol === "http:" && (hostname === "127.0.0.1" || hostname === "localhost");
  } catch {
    return false;
  }
}

export function webEmailAuthEnabledFromEnv(
  env: WebEmailAuthEnv = import.meta.env as WebEmailAuthEnv,
): boolean {
  if (parseTruthyFlag(env.VITE_EMAIL_AUTH_ENABLED)) return true;
  return webEmailAuthLoopbackProdBuild(env);
}