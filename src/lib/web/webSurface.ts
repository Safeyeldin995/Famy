/** Public web allowlist: landing, legal, admin staff entry, customer services and account, provider area, online lessons, APIs. */

import { isOnlineWebSurfacePath } from "./onlineWebSurface";

export const ACCOUNT_DELETE_INTENT = "account-delete";
/** Public account deletion page (Google Play web deletion URL). */
export const ACCOUNT_DELETE_PATH = "/account/delete";

export type WebSurfaceOptions = {
  /** When true, customer email/OAuth web auth routes and their post-login destinations are served. */
  customerEmailAuthEnabled?: boolean;
};

/** Customer app paths exposed on the public website when `VITE_EMAIL_AUTH_ENABLED` is on. */
export const CUSTOMER_EMAIL_AUTH_WEB_PATHS = [
  "/auth/signup",
  "/auth/email-login",
  "/auth/email-forgot",
  "/auth/reset-password",
  "/auth/phone",
  "/auth/set-password",
  "/otp",
  "/login",
  "/setup",
  "/home",
] as const;

export function isCustomerEmailAuthWebPath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  return (CUSTOMER_EMAIL_AUTH_WEB_PATHS as readonly string[]).includes(path);
}

/**
 * Customer area served on the website: every service (online and at home), booking,
 * and the account pages behind «حسابي». Signed-out visitors may browse services and
 * providers; the rest needs a session (see {@link isCustomerSignedInWebPath}).
 */
const CUSTOMER_WEB_EXACT = new Set([
  "/home",
  "/account",
  "/search",
  "/bookings",
  "/profile",
  "/family-members",
  "/addresses",
  "/notification-preferences",
  "/favorites",
  "/promo-codes",
  "/messages",
  "/notifications",
]);
const CUSTOMER_WEB_PREFIXES = [
  "/category/",
  "/book/",
  "/booking/",
  "/family-members/",
  "/addresses/",
  "/messages/",
] as const;

export function isCustomerWebPath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  if (CUSTOMER_WEB_EXACT.has(path)) return true;
  return CUSTOMER_WEB_PREFIXES.some(
    (prefix) => path.startsWith(prefix) && path.length > prefix.length,
  );
}

/** The conversation id of a chat link (/messages/<id>), or null. */
export function conversationIdFromPath(pathname: string): string | null {
  return normalizeWebPathname(pathname).match(/^\/messages\/([^/?#]+)$/)?.[1] ?? null;
}

/** Customer web pages that need a signed-in customer (browsing services does not). */
export function isCustomerSignedInWebPath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  if (!isCustomerWebPath(path)) return false;
  return !(path === "/home" || path === "/search" || path.startsWith("/category/"));
}

/**
 * Customer pages that visitors may open signed out (search, a category, the online
 * tutor list): they render on the server for everyone, so they are hidden only
 * once the account is known to be an admin or a provider.
 */
export function isCustomerBrowseWebPath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  return (
    path === "/search" ||
    (path.startsWith("/category/") && path.length > "/category/".length) ||
    path === "/online/tutors"
  );
}

/**
 * Online pages that only a signed-in customer uses: asking for a lesson, the
 * lessons list, the wallet and the children («أبنائي»). The lesson page itself
 * (/online/lessons/<id>) is shared with the tutor and stays open.
 */
export function isOnlineCustomerWebPath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  return (
    /^\/online\/tutors\/[^/]+\/request$/.test(path) ||
    path === "/online/lessons" ||
    path === "/online/wallet" ||
    path === "/online/students" ||
    path.startsWith("/online/students/") ||
    path === "/setup"
  );
}

/**
 * A safe page to return a customer to after login: same site only (starts with
 * "/", not "//"), no backslashes, spaces, quotes or control characters, no "."
 * or ".." segments or encoded dots and slashes, and a
 * customer page served on the website (services, providers, booking, account).
 * Returns null for anything else, so it can never become an open redirect.
 */
export function safeCustomerReturnTo(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\s"'<>\\\u0000-\u001f]/.test(value)) return null;
  const rawPath = value.split(/[?#]/)[0] ?? "";
  // No dot segments and no encoded dot, slash or backslash anywhere in the path.
  if (/%(2e|2f|5c)/i.test(rawPath)) return null;
  if (rawPath.split("/").some((segment) => segment === "." || segment === "..")) return null;
  const path = normalizeWebPathname(rawPath);
  if (!isCustomerWebPath(path) && !/^\/provider\/[^/]+$/.test(path)) return null;
  return value;
}

export function normalizeWebPathname(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

export function webSurfaceSearchParams(
  search: string | Record<string, unknown> | undefined,
): URLSearchParams {
  if (!search) return new URLSearchParams();
  if (typeof search === "string") {
    const raw = search.startsWith("?") ? search.slice(1) : search;
    return new URLSearchParams(raw);
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value == null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item != null) params.append(key, String(item));
      }
    } else {
      params.set(key, String(value));
    }
  }
  return params;
}

export function hasAccountDeleteIntent(params: URLSearchParams): boolean {
  return params.get("intent") === ACCOUNT_DELETE_INTENT;
}

export function isAccountDeletionAuthPath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  return (
    path === "/login" ||
    path === "/otp" ||
    path === "/auth/set-password" ||
    path === "/auth/forgot" ||
    path === "/auth/callback"
  );
}

/** The retired design-preview tree; old bookmarks go to the home page. */
export function isRetiredPreviewPath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  return path === "/preview" || path.startsWith("/preview/");
}

/** True when this URL may load on the public website (not redirected to `/`). */
export function isWebSurfacePathAllowed(
  pathname: string,
  search: string | Record<string, unknown> | undefined,
  options: WebSurfaceOptions,
): boolean {
  const path = normalizeWebPathname(pathname);
  const params = webSurfaceSearchParams(search);

  if (path.startsWith("/api/")) return true;

  if (path === "/") return true;
  if (path === "/about" || path === "/contact" || path === "/help") return true;
  if (path === "/staff") return true;
  if (path.startsWith("/admin")) return true;
  if (path === "/account/delete") return true;
  if (path === "/privacy" || path === "/terms" || path === "/data-deletion") return true;
  if (path.startsWith("/content/")) return true;
  if (path === "/auth/callback") return true;
  if (path === "/parent-guardian/flag") return true;
  if (path === "/open-in-app") return true;
  if (path.startsWith("/provider/")) return true;
  // The provider area (apply, setup, bookings, profile, earnings...) and its sign-up
  // path work on the website. Signed-out visitors are sent to /login by the pro layout.
  if (path === "/pro" || path.startsWith("/pro/")) return true;
  if (
    path === "/login" ||
    path === "/otp" ||
    path === "/auth/set-password" ||
    path === "/auth/forgot" ||
    path === "/setup" ||
    path === "/home"
  )
    return true;
  // Paymob returns here after unpaid-fee checkout (debtCheckout.server.ts); the page
  // hops to famy://home so the app's in-app browser closes (mobilePayments.ts).
  if (path === "/pay/fees-return") return true;

  if (isOnlineWebSurfacePath(path)) return true;

  // All services and the customer account work on the website (#913).
  if (isCustomerWebPath(path)) return true;

  if (path.startsWith("/online/lessons/") && params.get("paymob_return") === "1") {
    return true;
  }

  if (isAccountDeletionAuthPath(path) && hasAccountDeleteIntent(params)) {
    return true;
  }

  if (options.customerEmailAuthEnabled && isCustomerEmailAuthWebPath(path)) {
    return true;
  }

  return false;
}
