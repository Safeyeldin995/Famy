import { parseTruthyFlag } from "./emailAuthFlags.shared";

export function webEmailAuthEnabledFromEnv(
  env: { VITE_EMAIL_AUTH_ENABLED?: string } = import.meta.env as {
    VITE_EMAIL_AUTH_ENABLED?: string;
  },
): boolean {
  return parseTruthyFlag(env.VITE_EMAIL_AUTH_ENABLED);
}