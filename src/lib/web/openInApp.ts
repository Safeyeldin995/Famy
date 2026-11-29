import { mapNotificationDeepLink } from "@/lib/push/mapNotificationDeepLink";

/** The website has no provider area; provider links open the app instead. */
export const OPEN_IN_APP_PATH = "/open-in-app";
const APP_SCHEME = "famy://";

/** Only the provider area is sent to the app page; other paths keep their normal handling. */
export function isProviderAppOnlyPath(pathname: string): boolean {
  return pathname === "/pro" || pathname.startsWith("/pro/");
}

/** A same-site provider path, or null when the value is unsafe or not a provider path. */
export function safeProviderTarget(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (/[\s"'<>\\]/.test(value)) return null;
  const path = value.split(/[?#]/)[0] ?? "";
  return isProviderAppOnlyPath(path) ? value : null;
}

export function openInAppUrl(target: string): string {
  return `${OPEN_IN_APP_PATH}?to=${encodeURIComponent(target)}`;
}

/** famy:// link that opens the same screen in the provider app. */
export function providerAppDeepLink(target: string | null): string {
  const route = mapNotificationDeepLink(target, "provider");
  let pathname: string = route.pathname;
  const params = ("params" in route ? route.params : undefined) as
    Record<string, string> | undefined;
  for (const [key, value] of Object.entries(params ?? {})) {
    if (pathname.includes(`[${key}]`))
      pathname = pathname.replace(`[${key}]`, encodeURIComponent(value));
  }
  return `${APP_SCHEME}${pathname.replace(/^\//, "")}`;
}
