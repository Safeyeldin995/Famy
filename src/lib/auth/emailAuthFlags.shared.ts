/** Feature-flag parsing shared by web and mobile (no import.meta). */

export function parseTruthyFlag(raw: string | boolean | undefined | null): boolean {
  if (raw === true) return true;
  if (typeof raw === "string") {
    const v = raw.trim().toLowerCase();
    return v === "1" || v === "true" || v === "yes";
  }
  return false;
}

export function mobileEmailAuthEnabledFromEnv(env: {
  emailAuthEnabled?: boolean | string;
  EXPO_PUBLIC_EMAIL_AUTH_ENABLED?: string;
}): boolean {
  if (parseTruthyFlag(env.emailAuthEnabled)) return true;
  return env.EXPO_PUBLIC_EMAIL_AUTH_ENABLED === "1";
}