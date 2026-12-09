import Constants from "expo-constants";
import { mobileEmailAuthEnabledFromEnv } from "@shared/auth/emailAuthFlags.shared";

export function mobileEmailAuthEnabled(): boolean {
  const extra = Constants.expoConfig?.extra as { emailAuthEnabled?: boolean | string } | undefined;
  return mobileEmailAuthEnabledFromEnv({
    emailAuthEnabled: extra?.emailAuthEnabled,
    EXPO_PUBLIC_EMAIL_AUTH_ENABLED: process.env.EXPO_PUBLIC_EMAIL_AUTH_ENABLED,
  });
}