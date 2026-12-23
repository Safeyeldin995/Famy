/** famyeg.com is canonical; the legacy Vercel host still serves links already shared. */
const APP_LINK_HOSTS = ["famyeg.com", "famy-chi.vercel.app"];

function pathnameAndSearch(rawPath: string): { pathname: string; search: string } {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { pathname: "/", search: "" };
  }
  try {
    if (trimmed.includes("://")) {
      const url = new URL(trimmed);
      if (url.protocol === "famy:") {
        const path = `/${url.hostname}${url.pathname}`;
        return { pathname: path || "/", search: url.search };
      }
      return { pathname: url.pathname || "/", search: url.search };
    }
  } catch {
    // Fall through: treat as a path fragment.
  }
  // The fragment never reaches a route: it can carry sign-in tokens.
  const hashAt = trimmed.indexOf("#");
  const withoutHash = hashAt >= 0 ? trimmed.slice(0, hashAt) : trimmed;
  const q = withoutHash.indexOf("?");
  if (q >= 0) {
    return { pathname: withoutHash.slice(0, q) || "/", search: withoutHash.slice(q) };
  }
  if (!withoutHash) return { pathname: "/", search: "" };
  return { pathname: withoutHash.startsWith("/") ? withoutHash : `/${withoutHash}`, search: "" };
}

function isUniversalHost(hostname: string): boolean {
  return APP_LINK_HOSTS.some((h) => hostname === h || hostname === `www.${h}`);
}

/**
 * Rewrites incoming HTTPS universal-link paths into Expo Router routes.
 * Pure function for unit tests and +native-intent.
 */
export function rewriteIncomingAppLinkPath(rawPath: string): string {
  const { pathname, search } = pathnameAndSearch(rawPath);
  let host = "";
  try {
    if (rawPath.includes("://")) {
      host = new URL(rawPath).hostname;
    }
  } catch {
    host = "";
  }

  const segments = pathname.split("/").filter(Boolean);

  if (segments[0] === "auth" && segments[1] === "callback") {
    return `/auth/callback${search}`;
  }

  if (segments[0] === "p" && segments[1]) {
    return `/provider/${segments[1]}${search}`;
  }

  if (segments[0] === "online" && segments[1] === "lessons" && segments[2]) {
    const bookingId = segments[2];
    if (segments[3] === "room") {
      return `/lesson-link/${bookingId}${search}`;
    }
    return `/booking/${bookingId}${search}`;
  }

  if (segments[0] === "booking" && segments[1]) {
    return `${pathname}${search}`;
  }

  if (segments[0] === "provider" && segments[1]) {
    return `${pathname}${search}`;
  }

  if (host && isUniversalHost(host)) {
    return "/";
  }

  if (pathname === "/" || segments.length === 0) {
    return "/";
  }

  return `${pathname}${search}`;
}