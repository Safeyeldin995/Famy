/**
 * One account, one role (Product Owner rule, December 2026): an admin account is
 * only an admin, a provider account only a provider, a customer account only a
 * customer. Nobody is offered another role's features: no booking, family
 * members, wallet or customer pages for an admin or a provider, and no provider
 * area for a customer.
 *
 * Same order as the mobile app (mobile/src/lib/workspace.ts) and the site
 * header: admin, then provider, then customer.
 */
import type { Database } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth/useAuth";

type Role = Database["public"]["Enums"]["app_role"];

export type AccountKind = "admin" | "provider" | "customer" | "none";

export function accountKind(roles: readonly Role[]): AccountKind {
  if (roles.includes("admin")) return "admin";
  if (roles.includes("provider")) return "provider";
  if (roles.includes("customer")) return "customer";
  return "none";
}

export type AccountState =
  /** Session or roles not known yet. */
  | "loading"
  | "guest"
  /** Roles could not be read: let the page and the server decide. */
  | "unknown"
  | AccountKind;

export function accountState(auth: {
  loading: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  roles: readonly Role[];
  rolesError: boolean;
  rolesUserId: string | null;
}): AccountState {
  if (auth.loading) return "loading";
  if (!auth.isAuthenticated || !auth.userId) return "guest";
  if (auth.rolesError) return "unknown";
  if (auth.rolesUserId !== auth.userId) return "loading";
  return accountKind(auth.roles);
}

export type AccountWorkspace = {
  to: "/admin" | "/pro";
  labelKey: "accountWorkspace.admin" | "accountWorkspace.provider";
};

/** The account's own area, for the accounts that are not customers. */
export function accountWorkspace(state: AccountState): AccountWorkspace | null {
  if (state === "admin") return { to: "/admin", labelKey: "accountWorkspace.admin" };
  if (state === "provider") return { to: "/pro", labelKey: "accountWorkspace.provider" };
  return null;
}

/** Where «حسابي» in the site header goes. */
export function accountHomePath(signedIn: boolean, state: AccountState): string {
  if (!signedIn) return "/login";
  return accountWorkspace(state)?.to ?? "/home";
}

/**
 * What a booking call to action shows:
 *  - `book`: the booking link (guests, customers, roles unknown, and the
 *    server render before the browser has read the session);
 *  - `pending`: signed in, roles not read yet: keep the space, show nothing;
 *  - `workspace`: an admin or provider account: its own area instead;
 *  - `none`: signed in with no role: nothing to offer.
 */
export type BookingEntry =
  | { kind: "book" }
  | { kind: "pending" }
  | { kind: "workspace"; workspace: AccountWorkspace }
  | { kind: "none" };

export function bookingEntry(state: AccountState, sessionRead: boolean): BookingEntry {
  if (state === "guest" || state === "customer" || state === "unknown") return { kind: "book" };
  if (state === "loading") return sessionRead ? { kind: "pending" } : { kind: "book" };
  const workspace = accountWorkspace(state);
  return workspace ? { kind: "workspace", workspace } : { kind: "none" };
}

export function useAccountState() {
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const state = accountState({
    loading: auth.loading,
    isAuthenticated: auth.isAuthenticated,
    userId,
    roles: auth.roles,
    rolesError: auth.rolesError,
    rolesUserId: auth.rolesUserId,
  });
  return { state, signedIn: auth.isAuthenticated, sessionRead: !auth.loading };
}

export function useBookingEntry(): BookingEntry {
  const { state, sessionRead } = useAccountState();
  return bookingEntry(state, sessionRead);
}
