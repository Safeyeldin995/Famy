import { Link, useRouterState } from "@tanstack/react-router";
import { LayoutDashboard, ClipboardList, Wallet, User, Home, LogOut } from "lucide-react";
import { useMyProvider } from "@/lib/db/provider-queries";
import { proNavKeys } from "@/lib/provider/proHomeModel";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import { useProviderSignOut } from "@/lib/provider/useProviderSignOut";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FamyWordmark } from "@/components/famio/FamyWordmark";
import "./providerDesktop.css";
import { ICON_STROKE_BOLD } from "@/lib/icons/constants";
import { normalizeProPathname } from "@/lib/preview/previewPath";

export function ProviderShell({
  children,
  hideNav = false,
}: {
  children: ReactNode;
  hideNav?: boolean;
}) {
  return (
    <div className="pro-shell-page mx-auto flex min-h-dvh w-full min-w-0 flex-col overflow-x-hidden bg-[#FEFAFC]">
      <main
        className={`pro-surface min-w-0 flex-1 overflow-x-hidden ${hideNav ? "" : "pb-[5.5rem] lg:pb-0"}`}
      >
        {children}
      </main>
      {!hideNav && <ProviderBottomNav />}
    </div>
  );
}

const tabs = [
  { to: "/pro", labelKey: "pro.nav.dashboard", icon: LayoutDashboard },
  { to: "/pro/bookings", labelKey: "pro.nav.jobs", icon: ClipboardList },
  { to: "/pro/earnings", labelKey: "pro.nav.earnings", icon: Wallet },
  { to: "/pro/profile", labelKey: "pro.nav.profile", icon: User },
] as const;

/** Fewest items: Bookings and Earnings appear only after approval. */
function useVisibleTabs() {
  const provider = useMyProvider().data as { onboarding_status?: string | null } | undefined;
  const keys = proNavKeys(provider?.onboarding_status);
  const map = { dashboard: "pro.nav.dashboard", jobs: "pro.nav.jobs", earnings: "pro.nav.earnings", profile: "pro.nav.profile" } as const;
  return tabs.filter((tab) => keys.some((k) => map[k] === tab.labelKey));
}

export function ProviderBottomNav() {
  const { t } = useTranslation();
  const visibleTabs = useVisibleTabs();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navPath = normalizeProPathname(pathname);

  return (
    <nav
      className="pro-surface fixed inset-x-0 bottom-0 z-40 lg:hidden"
      aria-label={t("pro.nav.navAria")}
    >
      <div>
        <div className="safe-bottom border-t border-border/50 bg-surface/95 backdrop-blur-md">
          <ul className="grid" style={{ gridTemplateColumns: `repeat(${visibleTabs.length}, minmax(0, 1fr))` }}>
            {visibleTabs.map((tab) => {
              const active =
                tab.to === "/pro"
                  ? navPath === "/pro" || navPath === "/pro/"
                  : navPath.startsWith(tab.to);
              const Icon = tab.icon;
              return (
                <li key={tab.to}>
                  <Link
                    to={
                      (pathname.startsWith("/preview/pro") ? `/preview${tab.to}` : tab.to) as "/pro"
                    }
                    aria-current={active ? "page" : undefined}
                    className={`focus-ring pro-bn flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-2 ${active ? "on" : ""}`}
                  >
                    <Icon
                      className={`h-5 w-5 ${active ? "text-foreground" : "text-muted-foreground"}`}
                      strokeWidth={active ? ICON_STROKE_BOLD : 2}
                      aria-hidden="true"
                    />
                    <span
                      className={`max-w-full truncate text-[13px] font-bold ${active ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      {t(tab.labelKey)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </nav>
  );
}

function useProTabs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const preview = pathname.startsWith("/preview/pro");
  const navPath = normalizeProPathname(pathname);
  const visibleTabs = useVisibleTabs();
  return {
    pathname,
    items: visibleTabs.map((tab) => ({
      ...tab,
      href: (preview ? `/preview${tab.to}` : tab.to) as "/pro",
      active:
        tab.to === "/pro" ? navPath === "/pro" || navPath === "/pro/" : navPath.startsWith(tab.to),
    })),
  };
}

/**
 * Provider area frame. Phones keep the plain page with its bottom navigation.
 * From 1024px a start-side navigation with the Famy wordmark sits next to the page,
 * which is centred in a comfortable column (see providerDesktop.css).
 */
export function ProviderDesktopFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const signOut = useProviderSignOut();
  const { pathname, items } = useProTabs();
  const applying = /^\/(preview\/)?pro\/(apply|onboarding)/.test(pathname);
  return (
    <div className="pro-desktop">
      <header className="pro-topbar">
        <a href="/" className="focus-ring pro-topbar-brand" aria-label={t("pro.shell.backToSite")}>
          <FamyWordmark size="compact" />
        </a>
        <LanguageToggle variant="inline" />
        <a href="/" className="focus-ring pro-topbar-out pro-topbar-home" data-testid="pro-back-to-site" aria-label={t("pro.shell.backToSite")}>
          <Home size={20} aria-hidden="true" />
          <span>{t("pro.shell.backToSite")}</span>
        </a>
        <button type="button" onClick={() => void signOut()} className="focus-ring pro-topbar-out" aria-label={t("pro.profile.signOut")}>
          <LogOut size={20} aria-hidden="true" />
          <span>{t("pro.profile.signOut")}</span>
        </button>
      </header>
      <aside className="pro-side" aria-label={t("pro.nav.navAria")}>
        <a href="/" className="pro-side-brand focus-ring" aria-label={t("pro.shell.backToSite")}>
          <FamyWordmark size="compact" />
        </a>
        {applying ? (
          <p className="pro-side-hint">{t("pro.shell.applyHint")}</p>
        ) : (
          <ul className="pro-side-list">
            {items.map((tab) => {
              const Icon = tab.icon;
              return (
                <li key={tab.to}>
                  <Link
                    to={tab.href}
                    aria-current={tab.active ? "page" : undefined}
                    className={`pro-side-link focus-ring ${tab.active ? "on" : ""}`}
                  >
                    <Icon
                      className="h-5 w-5 shrink-0"
                      strokeWidth={tab.active ? ICON_STROKE_BOLD : 2}
                      aria-hidden="true"
                    />
                    <span className="truncate">{t(tab.labelKey)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <div className="pro-side-foot">
          <LanguageToggle variant="inline" />
          <a href="/" className="pro-side-link focus-ring">
            <Home className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t("pro.shell.backToSite")}</span>
          </a>
          <button type="button" onClick={() => void signOut()} className="pro-side-link focus-ring">
            <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t("pro.profile.signOut")}</span>
          </button>
        </div>
      </aside>
      <div className="pro-desktop-main">
        <div className="pro-wrap">{children}</div>
      </div>
    </div>
  );
}
