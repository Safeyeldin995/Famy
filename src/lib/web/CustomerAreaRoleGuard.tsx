import type { ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useProviderOnlyCustomerRedirect } from "@/lib/auth/providerOnlyCustomerGuard";
import {
  isCustomerBrowseWebPath,
  isCustomerSignedInWebPath,
  isOnlineCustomerWebPath,
} from "./webSurface";

function Guarded({ children }: { children: ReactNode }) {
  const { blocking } = useProviderOnlyCustomerRedirect();
  return blocking ? null : <>{children}</>;
}

function BrowseGuarded({ children }: { children: ReactNode }) {
  const { redirecting } = useProviderOnlyCustomerRedirect();
  return redirecting ? null : <>{children}</>;
}

/**
 * Customer pages on the website (booking, the account pages, family members,
 * addresses, the wallet, the online lessons...): admin accounts go to /admin and
 * provider accounts to /pro (one account, one role).
 */
export function CustomerAreaRoleGuard({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (isCustomerSignedInWebPath(pathname) || isOnlineCustomerWebPath(pathname)) {
    return <Guarded>{children}</Guarded>;
  }
  if (isCustomerBrowseWebPath(pathname)) return <BrowseGuarded>{children}</BrowseGuarded>;
  return <>{children}</>;
}
