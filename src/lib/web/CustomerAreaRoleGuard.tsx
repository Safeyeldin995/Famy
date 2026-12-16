import type { ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useProviderOnlyCustomerRedirect } from "@/lib/auth/providerOnlyCustomerGuard";
import { isCustomerSignedInWebPath } from "./webSurface";

function Guarded({ children }: { children: ReactNode }) {
  const { blocking } = useProviderOnlyCustomerRedirect();
  return blocking ? null : <>{children}</>;
}

/**
 * Customer account and booking pages on the website (profile, booking detail,
 * messages, addresses, family members, notification settings...): provider-only
 * and admin accounts go to their own area, as on /home, /book and /bookings.
 */
export function CustomerAreaRoleGuard({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return isCustomerSignedInWebPath(pathname) ? <Guarded>{children}</Guarded> : <>{children}</>;
}
