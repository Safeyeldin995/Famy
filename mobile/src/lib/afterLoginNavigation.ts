import { router } from "expo-router";
import { resolvePostLoginNavigation } from "@shared/push/resolvePostLoginNavigation";
import type { PushWorkspace } from "@shared/push/mapNotificationDeepLink";
import { clearPendingPushDeepLink, consumePendingPushDeepLink } from "./pendingPushDeepLink";
import type { Workspace } from "./session";
import { supabase } from "./supabase";

function toPushWorkspace(workspace: Workspace): PushWorkspace {
  return workspace === "provider" ? "provider" : "customer";
}

/**
 * Leaves the sign-in screens for good. The Android callback link opens on top of login, and
 * email login is pushed on it, so replacing only the top screen left login underneath: Back
 * showed it to a signed-in person. A saved push link not opened by now is dropped, except on
 * the start screen, which opens it itself.
 */
export function leaveSignIn(target: Parameters<typeof router.replace>[0]): void {
  if (router.canDismiss()) router.dismissAll();
  if (target !== "/") void clearPendingPushDeepLink().catch(() => undefined);
  router.replace(target);
}

/**
 * Signed in, but the profile or role could not be read: the start screen has Retry and Logout.
 * Returns false when nobody is signed in, so the caller shows its own error.
 */
export async function openStartIfSignedIn(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return false;
  leaveSignIn("/");
  return true;
}

/** Single post-login navigation entry: consumes at most one pending push deep link. */
export async function replaceAfterLoginNavigation(
  workspace: Workspace,
  defaultPath: string,
): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const pending = await consumePendingPushDeepLink(data.session?.user.id ?? null);
  const target = resolvePostLoginNavigation(pending, toPushWorkspace(workspace), defaultPath);
  if (typeof target === "string") {
    leaveSignIn(target as never);
    return;
  }
  leaveSignIn({
    pathname: target.pathname,
    params: target.params,
  } as never);
}
