import { CANONICAL_SITE_ORIGIN, LEGACY_SITE_HOSTS } from "./publicOrigin";

/**
 * famy-chi.vercel.app pages move permanently to famyeg.com (#731), so there is one
 * copy of the site for people and search engines. Machine traffic keeps working
 * on the old host: older app builds call /api/*, Android verifies app links at
 * /.well-known/*, open tabs call server functions (/_serverFn/*), and webhooks POST.
 * Only GET/HEAD page requests are redirected.
 */
export function legacyHostRedirectLocation(request: {
  method: string;
  url: string;
  headers: { get(name: string): string | null };
}): string | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  const host = (request.headers.get("x-forwarded-host") ?? url.host)
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");
  if (!LEGACY_SITE_HOSTS.includes(host)) return null;
  const path = url.pathname;
  if (
    path.startsWith("/api/") ||
    path.startsWith("/.well-known/") ||
    path.startsWith("/_serverFn")
  ) {
    return null;
  }
  return `${CANONICAL_SITE_ORIGIN}${path}${url.search}`;
}
