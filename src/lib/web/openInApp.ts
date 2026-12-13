import { mapNotificationDeepLink, type PushWorkspace } from "@/lib/push/mapNotificationDeepLink";

/** The website has no at-home customer area; those links open the app. */
export const OPEN_IN_APP_PATH = "/open-in-app";
const APP_SCHEME = "famy://";

/** The provider area lives in the app. */
export function isProviderAppOnlyPath(pathname: string): boolean {
  return pathname === "/pro" || pathname.startsWith("/pro/");
}

/**
 * Customer screens that only exist in the app (#717): at-home bookings, the
 * app home and doors, chat and notifications. Online lessons live under /online.
 */
export function isCustomerAppOnlyPath(pathname: string): boolean {
  return (
    pathname === "/home" ||
    pathname === "/bookings" ||
    pathname === "/favorites" ||
    pathname === "/notifications" ||
    pathname === "/messages" ||
    pathname === "/students" ||
    pathname === "/student-parent-link" ||
    pathname.startsWith("/booking/") ||
    pathname.startsWith("/category/") ||
    pathname.startsWith("/messages/") ||
    pathname.startsWith("/chat/") ||
    pathname.startsWith("/progress/")
  );
}

function safeSamePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (/[\s"'<>\\]/.test(value)) return null;
  return value;
}

function pathOnly(value: string): string {
  return value.split(/[?#]/)[0] ?? "";
}

/** A same-site provider path, or null when the value is unsafe or not a provider path. */
export function safeProviderTarget(value: unknown): string | null {
  const safe = safeSamePath(value);
  return safe && isProviderAppOnlyPath(pathOnly(safe)) ? safe : null;
}

/** A same-site path that only the app can open (provider or customer), or null. */
export function safeAppTarget(value: unknown): string | null {
  const safe = safeSamePath(value);
  if (!safe) return null;
  const path = pathOnly(safe);
  return isProviderAppOnlyPath(path) || isCustomerAppOnlyPath(path) ? safe : null;
}

export function openInAppUrl(target: string): string {
  return `${OPEN_IN_APP_PATH}?to=${encodeURIComponent(target)}`;
}

/** famy:// link that opens the same screen in the app, in the right workspace. */
export function appDeepLink(target: string | null): string {
  const workspace: PushWorkspace =
    target && isProviderAppOnlyPath(pathOnly(target))
      ? "provider"
      : target
        ? "customer"
        : "provider";
  const route = mapNotificationDeepLink(target, workspace);
  let pathname: string = route.pathname;
  const params = ("params" in route ? route.params : undefined) as
    Record<string, string> | undefined;
  for (const [key, value] of Object.entries(params ?? {})) {
    if (pathname.includes(`[${key}]`))
      pathname = pathname.replace(`[${key}]`, encodeURIComponent(value));
  }
  return `${APP_SCHEME}${pathname.replace(/^\//, "")}`;
}

/** famy:// link that opens the same screen in the provider app. */
export function providerAppDeepLink(target: string | null): string {
  return appDeepLink(target);
}

/**
 * Where a notification link (email button or website bell) should open on the
 * website (#717). Notifications carry app paths; the website only has the
 * online-lessons area, so:
 * - booking links open the lesson page, which shows online lessons and offers
 *   the app for at-home bookings;
 * - the wallet and «أبنائي» open their /online pages;
 * - other app-only screens open the «افتح التطبيق» page.
 * Returns null for unsafe values.
 */
export function webPathForAppLink(deepLink: string | null | undefined): string | null {
  if (!deepLink) return null;
  const withoutHash = deepLink.split("#")[0] ?? "";
  const safe = safeSamePath(withoutHash);
  if (!safe) return null;
  const path = pathOnly(safe).replace(/\/+$/, "") || "/";
  const query = safe.includes("?") ? safe.slice(safe.indexOf("?")) : "";

  const booking = path.match(/^\/(?:pro\/)?booking\/([^/]+)$/);
  if (booking) return `/online/lessons/${booking[1]}`;
  if (path === "/wallet") return "/online/wallet";
  if (path === "/account/students" || path.startsWith("/account/students/")) {
    return `/online/students${path.slice("/account/students".length)}${query}`;
  }
  // The provider area is served on the website; only customer at-home screens need the app.
  if (isCustomerAppOnlyPath(path)) return openInAppUrl(safe);
  return safe;
}
