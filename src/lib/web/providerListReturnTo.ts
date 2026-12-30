import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { safeCustomerReturnTo } from "./webSurface";

const KEY = "famy.providerListReturnTo";
export const PROVIDER_LIST_RETURN_TTL_MS = 30 * 60 * 1000;

type Stored = { to: string; at: number };

function storage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** Remember the customer list page (search or category filters) before opening a profile. */
export function rememberProviderListReturnTo(value: unknown, now = Date.now()): boolean {
  const to = safeCustomerReturnTo(value);
  const store = storage();
  if (!to || !store) return false;
  if (!to.startsWith("/search") && !to.startsWith("/category/")) return false;
  try {
    store.setItem(KEY, JSON.stringify({ to, at: now } satisfies Stored));
    return true;
  } catch {
    return false;
  }
}

/** Keeps the latest search or category URL so a provider profile can return to it. */
export function useRememberProviderListReturnTo() {
  const href = useRouterState({
    select: (s) => `${s.location.pathname}${s.location.searchStr ?? ""}`,
  });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    if (pathname.startsWith("/search") || pathname.startsWith("/category/")) {
      rememberProviderListReturnTo(href);
    }
  }, [href, pathname]);
}

function readProviderListReturnTo(now: number, remove: boolean): string | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(KEY);
    if (remove) store.removeItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (typeof parsed.at !== "number" || now - parsed.at > PROVIDER_LIST_RETURN_TTL_MS) return null;
    const to = safeCustomerReturnTo(parsed.to);
    return to && (to.startsWith("/search") || to.startsWith("/category/")) ? to : null;
  } catch {
    return null;
  }
}

export function peekProviderListReturnTo(now = Date.now()): string | null {
  return readProviderListReturnTo(now, false);
}

export function consumeProviderListReturnTo(now = Date.now()): string | null {
  return readProviderListReturnTo(now, true);
}