import { readWithRetry } from "@shared/query/readPolicy";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { handleUserBannedSession, isUserBannedAuthError } from "@/lib/auth/bannedAccountSession";
import { clearMobileAuthCookies } from "@/lib/auth/mobileAuthCookies";
import { resolveWorkspace, stackRedirect, type Workspace, type WorkspaceStack } from "./workspace";
import { logFamyEvent } from "@/lib/analytics";
import { needsCustomerPhoneVerification } from "@shared/auth/oauthProfileCompletion";
import { clearPendingPushDeepLink } from "./pendingPushDeepLink";
import { supabase } from "./supabase";

type SessionState = { session: Session | null; ready: boolean };

let signedIn = false;

/** Someone signed in since the app started, unlike a session the phone kept from before. */
export const signedInThisStart = () => signedIn;

const SessionContext = createContext<SessionState>({ session: null, ready: false });

/**
 * Single auth listener for the app. Clears cached queries whenever the signed-in
 * user changes so one account never sees another account's data.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [state, setState] = useState<SessionState>({ session: null, ready: false });

  useEffect(() => {
    let previousUserId: string | null | undefined;
    supabase.auth.getSession().then(({ data, error }) => {
      if (error && isUserBannedAuthError(error)) {
        void handleUserBannedSession();
        previousUserId = null;
        setState({ session: null, ready: true });
        return;
      }
      previousUserId = data.session?.user.id ?? null;
      setState({ session: data.session, ready: true });
      if (!data.session) {
        void import("@/lib/auth/mobileOtpApi").then(({ fetchMobileOtpContext }) =>
          fetchMobileOtpContext().then((ctx) => {
            if (!ctx.ok && ctx.status !== 0) return clearMobileAuthCookies();
          }),
        );
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const userId = session?.user.id ?? null;
      if (event === "SIGNED_OUT") {
        void clearMobileAuthCookies();
        // Only a real sign-out: with nobody signed in, the link waits for the coming sign-in.
        if (previousUserId) void clearPendingPushDeepLink().catch(() => undefined);
      }
      if (previousUserId !== undefined && (userId !== previousUserId || event === "SIGNED_OUT")) {
        qc.clear();
      }
      if (previousUserId !== undefined && userId && userId !== previousUserId) signedIn = true;
      if (event === "SIGNED_IN" && session?.user?.created_at) {
        const createdMs = Date.parse(session.user.created_at);
        if (Number.isFinite(createdMs) && Date.now() - createdMs < 5 * 60 * 1000) {
          void logFamyEvent("sign_up");
        }
      }
      previousUserId = userId;
      setState({ session, ready: true });
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);

  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}

/**
 * Keeps each account in its own workspace (one account, one role): an admin goes
 * to the web notice, a provider who opens a customer screen goes to the provider
 * dashboard, and a customer who opens a provider screen goes to the customer home.
 * `redirect` is null when the account belongs in this stack.
 */
export function useWorkspaceStackGate(stack: WorkspaceStack): {
  ready: boolean;
  redirect: ReturnType<typeof stackRedirect>;
} {
  const { session, ready } = useSession();
  // Keyed on the user, not the session object: a token refresh must not reload the stack.
  const userId = session?.user.id ?? null;
  const [result, setResult] = useState<{ redirect: ReturnType<typeof stackRedirect> } | null>(
    null,
  );

  useEffect(() => {
    if (!ready) return;
    if (!userId) {
      setResult({ redirect: null });
      return;
    }
    let cancelled = false;
    setResult(null);
    resolveWorkspace(userId)
      .then((r) => {
        if (!cancelled) setResult({ redirect: stackRedirect(stack, r.workspace) });
      })
      .catch(() => {
        // Offline: do not lock a signed-in user out because the role lookup failed.
        if (!cancelled) setResult({ redirect: null });
      });
    return () => {
      cancelled = true;
    };
  }, [ready, userId, stack]);

  return { ready: ready && result !== null, redirect: result?.redirect ?? null };
}

export type { Workspace } from "./workspace";
export { resolveWorkspace } from "./workspace";

/** Customer entry: OTP-verified phone and name before home; address setup is optional until booking. */
export async function customerLandingPath(
  userId: string,
): Promise<"/home" | "/setup" | "/oauth-setup"> {
  const { data, error } = await readWithRetry(() =>
    supabase
    .from("profiles")
    .select("full_name, phone, phone_verified")
    .eq("id", userId)
    .maybeSingle(),
  );
  if (error) throw error;
  if (
    !data?.full_name?.trim() ||
    needsCustomerPhoneVerification({
      profilePhone: data?.phone,
      profilePhoneVerified: data?.phone_verified,
    })
  ) {
    return "/oauth-setup";
  }
  return "/home";
}
