import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { accountWorkspace, useAccountState, type AccountState } from "@/lib/auth/accountRole";

/**
 * Where a non-customer account goes when it opens a customer page: admin →
 * /admin, provider → /pro (also a provider that once had a customer role:
 * one account, one role). Customers, guests, roles not known yet or not
 * readable, and accounts with no role stay.
 */
export function customerPageRedirect(state: AccountState): "/admin" | "/pro" | null {
  return accountWorkspace(state)?.to ?? null;
}

/**
 * Sends admin and provider accounts away from customer pages to their own area.
 * `blocking` is true while the roles load (signed-in customer pages render
 * nothing meanwhile) and while redirecting; `redirecting` only in the latter.
 */
export function useProviderOnlyCustomerRedirect(): { blocking: boolean; redirecting: boolean } {
  const { state } = useAccountState();
  return useCustomerPageRedirect(state);
}

/** The same redirect for a caller that has already read the account state. */
export function useCustomerPageRedirect(state: AccountState): {
  blocking: boolean;
  redirecting: boolean;
} {
  const nav = useNavigate();
  const target = customerPageRedirect(state);

  useEffect(() => {
    if (target) void nav({ to: target, replace: true });
  }, [target, nav]);

  return { blocking: state === "loading" || target !== null, redirecting: target !== null };
}
