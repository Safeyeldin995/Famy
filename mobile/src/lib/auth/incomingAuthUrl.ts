import * as Linking from "expo-linking";

/**
 * Keeps the last auth-callback link the app received while it was running.
 *
 * When the app is already open (the usual case after the Google page), the
 * "url" event fires before expo-router mounts /auth/callback, so the screen
 * cannot catch it with its own listener, and getInitialURL() only knows the
 * link that cold-started the app. Installed once from the root layout.
 */
let latestAuthUrl: string | null = null;
let installed = false;

const AUTH_CALLBACK_URL = "famy://auth/callback";

/** Exactly famy://auth/callback, optionally followed by ?query or #fragment. */
export function isAuthCallbackUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed.startsWith(AUTH_CALLBACK_URL)) return false;
  const next = trimmed.charAt(AUTH_CALLBACK_URL.length);
  return next === "" || next === "?" || next === "#";
}

export function installIncomingAuthUrlCapture(): void {
  if (installed) return;
  installed = true;
  Linking.addEventListener("url", ({ url }) => {
    if (url && isAuthCallbackUrl(url)) latestAuthUrl = url;
  });
}

/** Returns the captured link once, so a later visit cannot reuse old tokens. */
export function takeIncomingAuthUrl(): string | null {
  const url = latestAuthUrl;
  latestAuthUrl = null;
  return url;
}
