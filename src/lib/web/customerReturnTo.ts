import { conversationIdFromPath, safeCustomerReturnTo } from "./webSurface";

const KEY = "famy.customerReturnTo";
/** A remembered page older than this is ignored (the visitor moved on). */
export const CUSTOMER_RETURN_TO_TTL_MS = 30 * 60 * 1000;

type Stored = { to: string; at: number };

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Remember where a signed-out customer was going; unsafe values are dropped. */
export function rememberCustomerReturnTo(value: unknown, now = Date.now()): boolean {
  const to = safeCustomerReturnTo(value);
  const store = storage();
  if (!to || !store) return false;
  try {
    store.setItem(KEY, JSON.stringify({ to, at: now } satisfies Stored));
    return true;
  } catch {
    return false;
  }
}

/** Read and clear the remembered page; null when none, expired or unsafe. */
export function consumeCustomerReturnTo(now = Date.now()): string | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(KEY);
    store.removeItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (typeof parsed.at !== "number" || now - parsed.at > CUSTOMER_RETURN_TO_TTL_MS) return null;
    return safeCustomerReturnTo(parsed.to);
  } catch {
    return null;
  }
}

function isOwnStaffArea(pathname: string): boolean {
  return (
    pathname === "/pro" ||
    pathname.startsWith("/pro/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

/**
 * After login, a signed-in user on `pathname`: on /home, the remembered customer
 * page (consumed once); on the provider or admin area, the remembered page is
 * cleared and null returned; anywhere else, nothing changes. One exception: a
 * chat link («رسالة جديدة» email) is written the same way for providers, so /pro
 * follows it and CustomerAreaRoleGuard opens the chat of that booking.
 */
export function resolvePostLoginReturn(pathname: string, now = Date.now()): string | null {
  if (pathname === "/home") {
    const target = consumeCustomerReturnTo(now);
    return target && target !== "/home" ? target : null;
  }
  if (isOwnStaffArea(pathname)) {
    const target = consumeCustomerReturnTo(now);
    if (pathname === "/pro" && target && conversationIdFromPath(target)) return target;
  }
  return null;
}
