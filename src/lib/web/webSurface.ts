/** Public web allowlist: landing, legal, admin staff entry, app-deeplink helpers, online lessons, APIs. */

import { isOnlineWebSurfacePath } from "./onlineWebSurface";

export const ACCOUNT_DELETE_INTENT = "account-delete";
/** Public account deletion page (Google Play web deletion URL). */
export const ACCOUNT_DELETE_PATH = "/account/delete";

export type WebSurfaceOptions = {
  previewRoutesEnabled: boolean;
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

/** True when this URL may load on the public website (not redirected to `/`). */
export function isWebSurfacePathAllowed(
  pathname: string,
  search: string | Record<string, unknown> | undefined,
  options: WebSurfaceOptions,
): boolean {
  const path = normalizeWebPathname(pathname);
  const params = webSurfaceSearchParams(search);

  if (path.startsWith("/api/")) return true;

  if (options.previewRoutesEnabled && (path === "/preview" || path.startsWith("/preview/"))) {
    return true;
  }

  if (path === "/") return true;
  if (path === "/about" || path === "/contact" || path === "/help") return true;
  if (path === "/staff") return true;
  if (path.startsWith("/admin")) return true;
  if (path === "/account/delete") return true;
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

  if (path.startsWith("/booking/")) {
    return params.get("paymob_return") === "1";
  }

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
