/**
 * Who is looking at the marketplace, for the customer-only search RPCs
 * (search_marketplace_providers, marketplace_provider_details).
 *
 * Those RPCs accept only a signed-in customer who is not also a provider
 * (they raise 42501 'Customer identity required' otherwise). The website asks
 * them only for a `customer`; guests use the anon-safe guest RPCs, and every
 * other account (admin, provider, no role) sees a clear notice instead.
 */
import type { Database } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth/useAuth";

type Role = Database["public"]["Enums"]["app_role"];

export type MarketplaceViewer =
  /** Session or roles not known yet: call nothing. */
  | "loading"
  | "guest"
  | "customer"
  /** Signed in, but the server would refuse the customer search (admin, provider, no role). */
  | "notCustomer"
  /** Roles could not be read: let the server decide, and map its 42501 to the notice. */
  | "unknown";

/** Same rule as the RPCs: a customer role and no provider role. */
export function isMarketplaceCustomer(roles: readonly Role[]): boolean {
  return roles.includes("customer") && !roles.includes("provider");
}

export function marketplaceViewer(auth: {
  loading: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  roles: readonly Role[];
  rolesError: boolean;
  rolesUserId: string | null;
}): MarketplaceViewer {
  if (auth.loading) return "loading";
  if (!auth.isAuthenticated || !auth.userId) return "guest";
  if (auth.rolesError) return "unknown";
  if (auth.rolesUserId !== auth.userId) return "loading";
  return isMarketplaceCustomer(auth.roles) ? "customer" : "notCustomer";
}

export function useMarketplaceViewer() {
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const viewer = marketplaceViewer({
    loading: auth.loading,
    isAuthenticated: auth.isAuthenticated,
    userId,
    roles: auth.roles,
    rolesError: auth.rolesError,
    rolesUserId: auth.rolesUserId,
  });
  return { viewer, userId, isProvider: auth.isProvider };
}
