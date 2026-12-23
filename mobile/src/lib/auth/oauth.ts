import { readWithRetry } from "@shared/query/readPolicy";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import Constants from "expo-constants";
import { Platform } from "react-native";
import {
  mobileOAuthRedirectUrl,
  parseEmailLoginEnabled,
  parseOAuthProviders,
  resolvePostOAuthNavigationTarget,
  type OAuthProvider,
} from "@shared/auth/oauthShared";
import { formatAppleFullName } from "@shared/auth/appleFullName";
import { oauthProviderQueryParams } from "@shared/auth/oauthProviderOptions";
import { mobileAppleSignInConfiguredFromEnv } from "./mobileAppleSignIn";
import { startAppleAuthorizationCodeCapture } from "./appleTokenCapture";
import { OAUTH_MISSING_TOKENS, OAuthCallbackError } from "./oauthCallbackUrl";
import { completeOAuthSessionFromUrl, trackMobileOAuthBrowserSignIn } from "./oauthCallbackSession";
import { takeIncomingAuthUrl } from "./incomingAuthUrl";
import {
  clearOAuthSignInPending,
  markOAuthSignInPending,
  withOAuthNonce,
} from "./oauthPendingSignIn";
import { createOAuthNonce } from "./oauthNonce";
import { appConfig, supabase } from "@/lib/supabase";

type Extra = {
  oauthProviders?: string;
  scheme?: string;
  appleSignInReady?: boolean | string;
};

WebBrowser.maybeCompleteAuthSession();

function appScheme() {
  const extra = Constants.expoConfig?.extra as Extra | undefined;
  return extra?.scheme ?? Constants.expoConfig?.scheme ?? "famy";
}

export function enabledMobileOAuthProviders(): OAuthProvider[] {
  const extra = Constants.expoConfig?.extra as Extra | undefined;
  return parseOAuthProviders(extra?.oauthProviders);
}

export function mobileEmailLoginEnabled(): boolean {
  const extra = Constants.expoConfig?.extra as Extra | undefined;
  return parseEmailLoginEnabled(extra?.oauthProviders);
}

export function mobileAppleSignInConfigured(): boolean {
  const extra = Constants.expoConfig?.extra as Extra | undefined;
  return mobileAppleSignInConfiguredFromEnv({
    appleSignInReady: extra?.appleSignInReady,
    EXPO_PUBLIC_APPLE_SIGNIN_READY: process.env.EXPO_PUBLIC_APPLE_SIGNIN_READY,
  });
}

export function showAppleSignInOnMobile() {
  return (
    Platform.OS === "ios" &&
    enabledMobileOAuthProviders().includes("apple") &&
    mobileAppleSignInConfigured()
  );
}

/** Google (and Apple on Android) via system browser + deep link back into the app. */
export function signInWithMobileOAuthBrowser(provider: OAuthProvider): Promise<void> {
  return trackMobileOAuthBrowserSignIn(runMobileOAuthBrowser(provider));
}

async function runMobileOAuthBrowser(provider: OAuthProvider) {
  // One nonce per attempt: Supabase sends the app back to
  // famy://auth/callback?oauth_nonce=<nonce>#access_token=…, and the callback
  // is applied only when that nonce matches the one saved below.
  const nonce = createOAuthNonce();
  const redirectTo = withOAuthNonce(mobileOAuthRedirectUrl(String(appScheme())), nonce);
  const queryParams = oauthProviderQueryParams(provider);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      ...(queryParams ? { queryParams } : {}),
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error("OAUTH_NO_URL");

  // Stored before the browser opens and kept if Android kills the app meanwhile:
  // the callback link is accepted only while this flag is there and its nonce matches.
  await markOAuthSignInPending(nonce);
  if (process.env.EXPO_PUBLIC_FAMY_CI_LOCAL_OAUTH_NONCE_LOG === "1") {
    // Emulator test builds only (mobile-apk.yml, backend ci-local): Maestro
    // journey 27 reads this line from logcat to open the callback link with the
    // right nonce. Expo inlines EXPO_PUBLIC_* at build time, so in every other
    // build this is `undefined === "1"` and the minifier removes the whole
    // branch; app.config.js refuses the variable outside ci-local builds and
    // CI checks the production bundle has no trace of it.
    console.info(`[famy-ci-local] oauth_nonce=${nonce}`);
  }
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== "success" || !result.url) {
    // "cancel" is the person closing the sign-in. On Android a "dismiss" can
    // win the race against the redirect, so the flag stays for the callback screen.
    if (result.type === "cancel") await clearOAuthSignInPending();
    throw new Error(result.type === "cancel" ? "OAUTH_CANCELLED" : "OAUTH_FAILED");
  }
  const outcome = await completeOAuthSessionFromUrl(result.url);
  // This redirect is handled: the callback screen must not pick it up again.
  takeIncomingAuthUrl();
  if (outcome === "no_tokens") {
    throw new OAuthCallbackError(OAUTH_MISSING_TOKENS);
  }
}

/** Sign in with Apple on iOS using the native sheet and Supabase id_token flow. */
export async function signInWithAppleNative() {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
    nonce: hashedNonce,
  });
  if (!credential.identityToken) throw new Error("APPLE_NO_TOKEN");
  const { error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: credential.identityToken,
    nonce: rawNonce,
  });
  if (error) throw error;

  // Lets the server revoke this Apple sign-in when the account is deleted (issue #509).
  // Runs in the background: sign-in never waits on it.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  startAppleAuthorizationCodeCapture({
    authorizationCode: credential.authorizationCode,
    accessToken: session?.access_token,
    webOrigin: appConfig.webOrigin,
  });

  const fullName = formatAppleFullName(credential.fullName);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const metadataPatch: Record<string, string> = {};

  if (fullName) {
    const { data: profile, error: profileError } = await readWithRetry(() =>
      supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    );
    if (profileError) {
      // Apple sends the name once. The saved name is unknown, so leave the profile alone and
      // keep Apple's name on the account; the setup screen offers it if the profile has none.
      metadataPatch.full_name = fullName;
    } else if (!profile?.full_name?.trim()) {
      await supabase.from("profiles").update({ full_name: fullName }).eq("id", user.id);
      metadataPatch.full_name = fullName;
    }
  }

  if (Object.keys(metadataPatch).length > 0) {
    await supabase.auth.updateUser({
      data: { ...user.user_metadata, ...metadataPatch },
    });
  }
}

export type PostMobileOAuthRoute =
  { kind: "setup" } | { kind: "in_app"; path: string } | { kind: "web_admin" };

/**
 * Mirrors web `/auth/callback`: setup when phone or name is missing, else customer home.
 * Admin accounts open the web workspace; provider OAuth is not offered on login.
 */
export async function resolvePostMobileOAuthRoute(): Promise<PostMobileOAuthRoute> {
  const { data: sessionRes } = await supabase.auth.getSession();
  const userId = sessionRes.session?.user.id;
  if (!userId) throw new Error("OAUTH_NO_SESSION");

  // A failed read must not pick a screen: without the profile a customer looks new, and
  // without the roles a provider looks like a customer. The callers show the error.
  const { data: profile, error: profileError } = await readWithRetry(() =>
    supabase
      .from("profiles")
      .select("phone, full_name, phone_verified, email")
      .eq("id", userId)
      .maybeSingle(),
  );
  if (profileError) throw profileError;
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: rolesRows, error: rolesError } = await readWithRetry(() =>
    supabase.from("user_roles").select("role").eq("user_id", userId),
  );
  if (rolesError) throw rolesError;
  const roles = (rolesRows ?? []).map((r) => r.role as string);
  if (roles.includes("admin")) return { kind: "web_admin" };
  if (roles.includes("provider")) return { kind: "in_app", path: "/dashboard" };

  const target = resolvePostOAuthNavigationTarget({
    profilePhone: profile?.phone,
    profileFullName: profile?.full_name,
    profilePhoneVerified: profile?.phone_verified,
    contactEmail: profile?.email ?? user?.email,
    landingPath: "/home",
  });
  // The shared rule answers with the web's /auth/phone; the app's screen for it is setup.
  return target === "/home" ? { kind: "in_app", path: "/home" } : { kind: "setup" };
}
