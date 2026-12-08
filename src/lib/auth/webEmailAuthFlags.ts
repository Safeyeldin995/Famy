import { parseTruthyFlag } from "./emailAuthFlags.shared";

type WebEmailAuthEnv = {
  VITE_EMAIL_AUTH_ENABLED?: string;
};

export function webEmailAuthEnabledFromEnv(
  env: WebEmailAuthEnv = import.meta.env as WebEmailAuthEnv,
): boolean {
  return parseTruthyFlag(env.VITE_EMAIL_AUTH_ENABLED);
}