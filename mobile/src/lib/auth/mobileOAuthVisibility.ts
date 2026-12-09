import { Platform } from "react-native";
import type { OAuthProvider } from "@shared/auth/oauthShared";
import { mobileAppleSignInConfiguredFromEnv } from "./mobileAppleSignIn";

/**
 * Apple guideline 4.8: on iOS, Google/Facebook may only appear when Sign in with
 * Apple is configured and shown too.
 */
export function showMobileOAuthProvider(opts: {
  provider: OAuthProvider;
  enabledProviders: OAuthProvider[];
  appleSignInReady: boolean;
}): boolean {
  if (!opts.enabledProviders.includes(opts.provider)) return false;
  if (opts.provider === "apple") {
    if (Platform.OS === "ios") return opts.appleSignInReady;
    return opts.appleSignInReady;
  }
  const thirdParty = opts.provider === "google" || opts.provider === "facebook";
  if (Platform.OS === "ios" && thirdParty) {
    const appleListed = opts.enabledProviders.includes("apple");
    if (appleListed && !opts.appleSignInReady) return false;
    if (appleListed && opts.appleSignInReady) return true;
  }
  return true;
}

export function mobileAppleSignInReadyFromExtra(extra: {
  appleSignInReady?: boolean | string;
}): boolean {
  return mobileAppleSignInConfiguredFromEnv({
    appleSignInReady: extra.appleSignInReady,
    EXPO_PUBLIC_APPLE_SIGNIN_READY: process.env.EXPO_PUBLIC_APPLE_SIGNIN_READY,
  });
}