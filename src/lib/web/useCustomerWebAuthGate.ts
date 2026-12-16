import { useEffect } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth/useAuth";
import { isCustomerSignedInWebPath } from "./webSurface";

/**
 * Customer account and booking pages on the website need a session. Signed-out
 * visitors go to the login page; browsing services and providers stays open.
 */
export function useCustomerWebAuthGate(): void {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { loading, isAuthenticated } = useAuth();
  const nav = useNavigate();
  const needsSession = isCustomerSignedInWebPath(pathname);

  useEffect(() => {
    if (!needsSession || loading || isAuthenticated) return;
    void nav({ to: "/login", replace: true });
  }, [needsSession, loading, isAuthenticated, nav]);
}
