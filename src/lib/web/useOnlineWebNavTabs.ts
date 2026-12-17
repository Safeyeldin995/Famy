import { useMemo } from "react";
import { useAuth } from "@/lib/auth/useAuth";
import { useMyProvider } from "@/lib/db/provider-queries";
import { ONLINE_WEB_ROUTE_IDS } from "./onlineWebSurface";

export type OnlineWebNavTab = {
  to: string;
  key:
    | "onlineWeb.hub.navHome"
    | "onlineWeb.nav.tutors"
    | "onlineWeb.nav.lessons"
    | "onlineWeb.nav.wallet"
    | "onlineWeb.nav.providerRequests"
    | "onlineWeb.nav.providerLessons"
    | "onlineWeb.nav.providerSettings";
};

export function useOnlineWebNavTabs(): OnlineWebNavTab[] {
  // Follow the live auth state (a cached session check went stale after sign-in).
  const { isAuthenticated } = useAuth();
  const providerQ = useMyProvider();

  return useMemo(() => {
    const signedIn = isAuthenticated;
    const isProvider = isAuthenticated && Boolean(providerQ.data?.id);

    if (isProvider) {
      return [
        { to: ONLINE_WEB_ROUTE_IDS.home, key: "onlineWeb.hub.navHome" },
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

    const tabs: OnlineWebNavTab[] = [
      { to: ONLINE_WEB_ROUTE_IDS.home, key: "onlineWeb.hub.navHome" },
      { to: ONLINE_WEB_ROUTE_IDS.tutors, key: "onlineWeb.nav.tutors" },
    ];
    if (signedIn) {
      tabs.push(
        { to: ONLINE_WEB_ROUTE_IDS.lessons, key: "onlineWeb.nav.lessons" },
        { to: ONLINE_WEB_ROUTE_IDS.wallet, key: "onlineWeb.nav.wallet" },
      );
    }
    return tabs;
  }, [isAuthenticated, providerQ.data?.id]);
}