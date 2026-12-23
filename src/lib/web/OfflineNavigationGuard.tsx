import { useEffect } from "react";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { isOffline } from "@/lib/query/readPolicy";

const TOAST_ID = "offline-navigation";

/**
 * True when the page's code is already here: the router drops `preload` once it is loaded.
 * It never tries the download offline: Chrome remembers a failed import, so the same page
 * would fail again after reconnecting.
 */
function pageCodeLoaded(router: AnyRouter, pathname: string): boolean {
  const [routes] = router.getMatchedRoutes(pathname);
  return routes.every((route) => {
    const component = route.options.component as { preload?: unknown } | undefined;
    return !component?.preload;
  });
}

/**
 * Offline, a page whose code was never downloaded cannot open. The router takes that for an
 * old deploy and reloads, which leaves the browser's own offline page. So while offline, such
 * a tap keeps the current page and says why; the page opens on retry or on reconnect.
 * Online nothing is registered: the router's reload still recovers from an old deploy.
 */
export function OfflineNavigationGuard() {
  const router = useRouter();
  const { t } = useTranslation();

  useEffect(() => {
    let unblock: (() => void) | undefined;
    let wanted: string | null = null;
    /** Closes the message, if shown, and returns the page it was about. */
    const settle = () => {
      const href = wanted;
      wanted = null;
      if (href) toast.dismiss(TOAST_ID);
      return href;
    };
    const update = () => {
      unblock?.();
      unblock = undefined;
      if (!isOffline()) {
        const href = settle();
        if (href) router.history.push(href);
        return;
      }
      unblock = router.history.block({
        enableBeforeUnload: false,
        blockerFn: async ({ nextLocation }) => {
          if (pageCodeLoaded(router, nextLocation.pathname)) {
            settle();
            return false;
          }
          wanted = nextLocation.href;
          toast.error(t("common.offlineTitle"), {
            id: TOAST_ID,
            description: t("common.offlineBody"),
            // Not over the bottom tabs: pages already opened still work.
            position: "top-center",
            duration: Infinity,
            action: {
              label: t("common.retry"),
              onClick: (event) => {
                event.preventDefault();
                if (wanted) router.history.push(wanted);
              },
            },
            onDismiss: () => {
              wanted = null;
            },
          });
          return true;
        },
      });
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      unblock?.();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [router, t]);

  return null;
}
