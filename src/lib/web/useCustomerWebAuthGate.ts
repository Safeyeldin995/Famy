import { useEffect } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth/useAuth";
import { rememberCustomerReturnTo, resolvePostLoginReturn } from "./customerReturnTo";
import { isCustomerSignedInWebPath } from "./webSurface";

/**
 * Customer account and booking pages on the website need a session. Signed-out
 * visitors go to the login page; browsing services and providers stays open.
 * After login (any method) the customer lands on /home, and is then sent back to
 * the page they were on (only a safe customer page, see safeCustomerReturnTo).
 */
export function useCustomerWebAuthGate(): void {
  const location = useRouterState({ select: (s) => s.location });
  const { loading, isAuthenticated } = useAuth();
  const nav = useNavigate();
  const pathname = location.pathname;
  const href = location.href;
  const next = (location.search as Record<string, unknown> | undefined)?.next;
  const needsSession = isCustomerSignedInWebPath(pathname);

  useEffect(() => {
    if (pathname === "/login" && next != null) rememberCustomerReturnTo(next);
  }, [pathname, next]);

  useEffect(() => {
    if (loading) return;
    if (!isAuthenticated) {
      if (!needsSession) return;
      rememberCustomerReturnTo(href);
      void nav({ to: "/login", search: { next: href } as never, replace: true });
      return;
    }
    // Providers and admins land in their own area: the saved customer page is cleared.
    const target = resolvePostLoginReturn(pathname);
    if (target) void nav({ href: target, replace: true });
  }, [needsSession, loading, isAuthenticated, nav, href, pathname]);
}
