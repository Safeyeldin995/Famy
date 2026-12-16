import { AdminPreviewContext, AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminMfaGate } from "@/components/admin/AdminMfaGate";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AdminChangePasswordButton } from "@/components/admin/AdminChangePassword";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useMyRole } from "@/lib/db/provider-queries";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import { normalizeAdminPathname } from "@/lib/preview/previewPath";
import { PanelLeftClose, PanelLeft, LogOut, Menu, X, ShieldCheck } from "lucide-react";
import { useAdminWorkQueueCounts } from "@/lib/db/admin-queries";
import { adminNavBadgeCount, adminNavBadgeUrgentCount } from "@/lib/admin/adminNavBadges";
import { useAdminStudentParentFlagCount } from "@/lib/db/student-parent-link-queries";
import {
  ADMIN_NAV,
  findAdminNavLocation,
  type AdminNavSection,
} from "@/components/admin/adminNavConfig";
import famyLogo from "@/assets/famy-wordmark.png";
import { AdminGlobalSearch } from "@/components/admin/AdminGlobalSearch";

export function AdminShell({
  children,
  previewMode = false,
}: {
  children: ReactNode;
  previewMode?: boolean;
}) {
  return (
    <AdminShellBody previewMode={previewMode} mfaPassed={false}>
      {children}
    </AdminShellBody>
  );
}

function AdminShellBody({
  children,
  previewMode,
  mfaPassed,
}: {
  children: ReactNode;
  previewMode: boolean;
  mfaPassed: boolean;
}) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const role = useMyRole();
  const rawPathname = useRouterState({ select: (s) => s.location.pathname });
  const isStatementPrint = /\/statement\/print\/?$/.test(rawPathname);
  const pathname = normalizeAdminPathname(rawPathname)
    .replace(/^\/admin\/provider\//, "/admin/providers/")
    .replace(/^\/admin\/customer\//, "/admin/customers/")
    .replace(/^\/admin\/price-change\//, "/admin/price-change-requests/")
    .replace(/^\/admin\/service-request\//, "/admin/service-requests/");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Admin RPCs 403 until the session is aal2, so the counts wait for the MFA gate.
  const countsEnabled = previewMode || mfaPassed;
  const queue = useAdminWorkQueueCounts({ enabled: countsEnabled });
  const studentParentFlags = useAdminStudentParentFlagCount({ enabled: countsEnabled });
  // Finance (pending settlements, providers at the cash limit) is counted by
  // admin_work_queue_counts(); only the student-link flags come from elsewhere.
  const navBadgeExtras = {
    studentParentFlags: studentParentFlags.data ?? 0,
  };
  const tabBadge = (to: string) =>
    queue.data != null ? adminNavBadgeCount(to, queue.data, navBadgeExtras) : 0;
  const tabUrgent = (to: string) =>
    queue.data != null ? adminNavBadgeUrgentCount(to, queue.data) : 0;
  const sectionBadge = (section: AdminNavSection) =>
    section.tabs.reduce((sum, tab) => sum + tabBadge(tab.to), 0);
  const sectionUrgent = (section: AdminNavSection) =>
    section.tabs.reduce((sum, tab) => sum + tabUrgent(tab.to), 0);
  const mobileTabs = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const tab = mobileTabs.current?.querySelector<HTMLElement>('[data-admin-active="true"]');
    tab?.scrollIntoView({ block: "nearest" });
  }, [mobileNavOpen]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [rawPathname]);

  useEffect(() => {
    if (previewMode) return;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session?.user) nav({ to: "/staff", replace: true });
    })();
  }, [nav, previewMode]);

  if (!previewMode && role.isLoading) {
    return (
      <div
        className="grid min-h-dvh place-items-center bg-background"
        role="status"
        aria-live="polite"
      >
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand/20 border-t-brand" />
        <span className="sr-only">{t("common.loading")}</span>
      </div>
    );
  }

  if (!previewMode && role.data !== "admin") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background px-8 text-center">
        <ShieldCheck className="h-10 w-10 text-brand" />
        <h1 className="text-xl font-extrabold">{t("admin.layout.adminOnlyTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("admin.layout.adminOnlyBody")}</p>
        <Link to="/" className="focus-ring mt-2 text-sm font-semibold text-brand">
          {t("admin.layout.backToSite")}
        </Link>
      </div>
    );
  }

  if (isStatementPrint) {
    const printBody = (
      <AdminPreviewContext.Provider value={previewMode}>{children}</AdminPreviewContext.Provider>
    );
    return previewMode || mfaPassed ? (
      printBody
    ) : (
      <AdminMfaGate>
        <AdminShellBody previewMode={previewMode} mfaPassed>
          {children}
        </AdminShellBody>
      </AdminMfaGate>
    );
  }

  const location = findAdminNavLocation(pathname);
  const currentSection = location?.section ?? null;

  const badgePill = (count: number, urgent: number, active: boolean) =>
    count > 0 ? (
      <span
        className={`min-w-[1.25rem] shrink-0 rounded-md px-1.5 py-0.5 text-center text-[11px] font-extrabold tabular-nums ${
          urgent > 0
            ? "bg-coral text-white"
            : active
              ? "bg-brand-foreground/20 text-brand-foreground"
              : "bg-brand/15 text-brand"
        }`}
      >
        {count > 99 ? "99+" : count.toLocaleString("en-US")}
      </span>
    ) : null;

  const shell = (
    <AdminPreviewContext.Provider value={previewMode}>
      <div className="min-h-dvh overflow-x-clip bg-background text-foreground">
        <header className="sticky top-0 z-30 border-b border-border/50 bg-surface/95 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <Link to="/" className="focus-ring shrink-0 rounded-md" aria-label={t("admin.layout.backToSite")}>
                <img src={famyLogo} alt="Famy" className="h-6 w-auto object-contain" />
              </Link>
              <p className="hidden truncate text-sm font-extrabold text-foreground sm:block">
                {t("admin.layout.badge")}
              </p>
            </div>
            <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-2">
              <AdminGlobalSearch />
              <button
                type="button"
                className="focus-ring grid h-9 w-9 place-items-center rounded-lg border border-border bg-surface text-foreground lg:hidden"
                onClick={() => setMobileNavOpen((open) => !open)}
                aria-expanded={mobileNavOpen}
                aria-controls="admin-mobile-nav"
                aria-label={
                  mobileNavOpen
                    ? t("admin.layout.closeMenu", "Close menu")
                    : t("admin.layout.openMenu", "Open menu")
                }
              >
                {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              {previewMode ? (
                <Link
                  to="/preview"
                  className="focus-ring rounded-lg px-2 py-1.5 text-xs font-bold text-brand hover:bg-brand/10"
                >
                  {t("adminFinal.allScreens", "All screens")}
                </Link>
              ) : null}
              <Link
                to="/"
                className="focus-ring hidden items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-bold text-brand hover:bg-brand/10 sm:inline-flex"
              >
                {t("admin.layout.backToSite")}
              </Link>
              <LanguageToggle variant="inline" />
              {!previewMode ? <AdminChangePasswordButton /> : null}
              {!previewMode ? (
                <button
                  type="button"
                  onClick={async () => {
                    await supabase.auth.signOut({ scope: "local" });
                    nav({ to: "/staff", replace: true });
                  }}
                  className="focus-ring inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                  aria-label={t("admin.layout.signOut")}
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{t("admin.layout.signOut")}</span>
                </button>
              ) : null}
            </div>
          </div>
        </header>

        <div className="mx-auto flex max-w-[90rem] gap-0 lg:gap-6 lg:px-6 lg:py-5">
          <aside
            className={`hidden shrink-0 self-start border-border/50 bg-surface lg:sticky lg:top-[4.5rem] lg:block lg:rounded-xl lg:border lg:shadow-sm ${
              collapsed ? "w-[4.5rem]" : "w-60"
            }`}
          >
            <div className="flex items-center justify-end border-b border-border/40 p-1.5">
              <button
                type="button"
                onClick={() => setCollapsed((c) => !c)}
                className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                aria-label={
                  collapsed
                    ? t("admin.layout.expandSidebar", "Expand sidebar")
                    : t("admin.layout.collapseSidebar", "Collapse sidebar")
                }
              >
                {collapsed ? (
                  <PanelLeft className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>
            <nav
              className="max-h-[calc(100dvh-7.5rem)] overflow-y-auto p-2"
              aria-label={t("admin.layout.navAria", "Admin navigation")}
            >
              {ADMIN_NAV.map((group) => (
                <div key={group.key} className="mb-2.5 last:mb-0">
                  {group.titleKey && !collapsed ? (
                    <p className="mb-0.5 px-2 text-xs font-extrabold text-muted-foreground">
                      {t(group.titleKey)}
                    </p>
                  ) : null}
                  <ul className="space-y-0.5">
                    {group.sections.map((section) => {
                      const active = currentSection?.key === section.key;
                      const Icon = section.icon;
                      return (
                        <li key={section.key}>
                          <Link
                            to={section.tabs[0].to as "/admin"}
                            activeOptions={{ exact: true }}
                            title={collapsed ? t(section.labelKey) : undefined}
                            className={`focus-ring flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition-colors ${
                              active
                                ? "bg-brand text-brand-foreground shadow-sm"
                                : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                            }`}
                            aria-current={active ? "page" : undefined}
                          >
                            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {!collapsed ? (
                              <span className="min-w-0 flex-1 truncate">{t(section.labelKey)}</span>
                            ) : null}
                            {badgePill(sectionBadge(section), sectionUrgent(section), active)}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </aside>

          <main className="min-w-0 flex-1 bg-surface lg:rounded-xl lg:border lg:border-border/50 lg:shadow-sm">
            {mobileNavOpen ? (
              <nav
                id="admin-mobile-nav"
                ref={mobileTabs}
                className="max-h-[min(75dvh,36rem)] overflow-y-auto border-b border-border/50 bg-surface p-3 lg:hidden"
                aria-label={t("admin.layout.navAria", "Admin navigation")}
              >
                {ADMIN_NAV.map((group) => (
                  <div key={group.key} className="mb-3 last:mb-0">
                    {group.titleKey ? (
                      <p className="mb-1 px-1 text-xs font-extrabold text-muted-foreground">
                        {t(group.titleKey)}
                      </p>
                    ) : null}
                    <ul className="grid grid-cols-2 gap-1.5">
                      {group.sections.map((section) => {
                        const active = currentSection?.key === section.key;
                        return (
                          <li key={section.key}>
                            <Link
                              to={section.tabs[0].to as "/admin"}
                              activeOptions={{ exact: true }}
                              data-admin-active={active ? "true" : undefined}
                              className={`focus-ring flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${
                                active
                                  ? "bg-brand text-brand-foreground"
                                  : "bg-surface-2 text-foreground"
                              }`}
                              aria-current={active ? "page" : undefined}
                            >
                              <span className="min-w-0">{t(section.labelKey)}</span>
                              {badgePill(sectionBadge(section), sectionUrgent(section), active)}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </nav>
            ) : null}
            {location?.isListPage && currentSection ? (
              <div className="space-y-3 border-b border-border/50 px-4 pt-5 pb-3 sm:px-6">
                <h1 className="text-xl font-extrabold text-foreground">
                  {t(currentSection.labelKey)}
                </h1>
                {currentSection.tabs.length > 1 ? (
                  <nav
                    aria-label={t(currentSection.labelKey)}
                    className="-mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6"
                  >
                    <ul className="flex w-max gap-1.5">
                      {currentSection.tabs.map((tab) => {
                        const active = location.tab.to === tab.to;
                        const count = tabBadge(tab.to);
                        return (
                          <li key={tab.to}>
                            <Link
                              to={tab.to as "/admin"}
                              activeOptions={{ exact: true }}
                              aria-current={active ? "page" : undefined}
                              className={`focus-ring inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-bold ${
                                active
                                  ? "bg-brand text-brand-foreground"
                                  : count > 0
                                    ? "bg-surface-2 text-foreground hover:bg-brand/10"
                                    : "bg-surface-2 text-muted-foreground hover:bg-brand/10"
                              }`}
                            >
                              {t(tab.labelKey)}
                              {badgePill(count, tabUrgent(tab.to), active)}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </nav>
                ) : null}
              </div>
            ) : null}
            {children}
          </main>
        </div>
      </div>
    </AdminPreviewContext.Provider>
  );
  return previewMode || mfaPassed ? (
    shell
  ) : (
    <AdminMfaGate>
      <AdminShellBody previewMode={previewMode} mfaPassed>
        {children}
      </AdminShellBody>
    </AdminMfaGate>
  );
}
