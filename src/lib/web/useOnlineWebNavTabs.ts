import { useMemo } from "react";
import { useAuth } from "@/lib/auth/useAuth";
import { useBookingEntry } from "@/lib/auth/accountRole";
import { useMyProvider } from "@/lib/db/provider-queries";
import { ONLINE_WEB_ROUTE_IDS } from "./onlineWebSurface";

export type OnlineWebNavTab = {
  to: string;
  key:
    | "onlineWeb.hub.navHome"
    | "onlineWeb.nav.hubLessons"
    | "onlineWeb.nav.tutors"
    | "onlineWeb.nav.lessons"
    | "onlineWeb.nav.wallet"
    | "onlineWeb.nav.providerRequests"
    | "onlineWeb.nav.providerLessons"
    | "onlineWeb.nav.providerSettings"
    | "accountWorkspace.admin"
    | "accountWorkspace.provider";
};

export function useOnlineWebNavTabs(): OnlineWebNavTab[] {
  // Follow the live auth state (a cached session check went stale after sign-in).
  const { isAuthenticated } = useAuth();
  const providerQ = useMyProvider();
  const entry = useBookingEntry();

  return useMemo(() => {
    const signedIn = isAuthenticated;
    const isProvider = isAuthenticated && Boolean(providerQ.data?.id);

    if (isProvider) {
      return [
        { to: ONLINE_WEB_ROUTE_IDS.home, key: "onlineWeb.nav.hubLessons" },
        {
          to: ONLINE_WEB_ROUTE_IDS.providerRequests,
          key: "onlineWeb.nav.providerRequests",
        },
        {
          to: ONLINE_WEB_ROUTE_IDS.providerLessons,
          key: "onlineWeb.nav.providerLessons",
        },
        {
          to: ONLINE_WEB_ROUTE_IDS.providerSettings,
          key: "onlineWeb.nav.providerSettings",
        },
        // Earnings and the tutor profile live in the app (the website has no /pro).
      ];
    }

    // One account, one role: an admin (or a provider without a tutor profile) gets no
    // booking, lessons or wallet tab, only a way back to their own area.
    if (signedIn && entry.kind === "workspace") {
      return [
        { to: ONLINE_WEB_ROUTE_IDS.home, key: "onlineWeb.nav.hubLessons" },
        { to: entry.workspace.to, key: entry.workspace.labelKey },
      ];
    }
    if (signedIn && (entry.kind === "none" || entry.kind === "pending")) {
      return [{ to: ONLINE_WEB_ROUTE_IDS.home, key: "onlineWeb.nav.hubLessons" }];
    }

    const tabs: OnlineWebNavTab[] = [
      { to: ONLINE_WEB_ROUTE_IDS.home, key: "onlineWeb.nav.hubLessons" },
      { to: ONLINE_WEB_ROUTE_IDS.tutors, key: "onlineWeb.nav.tutors" },
    ];
    if (signedIn) {
      tabs.push(
        { to: ONLINE_WEB_ROUTE_IDS.lessons, key: "onlineWeb.nav.lessons" },
        { to: ONLINE_WEB_ROUTE_IDS.wallet, key: "onlineWeb.nav.wallet" },
      );
    }
    return tabs;
  }, [isAuthenticated, providerQ.data?.id, entry]);
}