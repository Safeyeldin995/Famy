import { readFailed } from "@/lib/query/readPolicy";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminMfaGate } from "@/components/admin/AdminMfaGate";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AdminChangePasswordButton } from "@/components/admin/AdminChangePassword";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useMyRole } from "@/lib/db/provider-queries";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import { LogOut, Menu, X, ShieldCheck } from "lucide-react";
import { useAdminWorkQueueCounts } from "@/lib/db/admin-queries";
import { useAdminStudentParentFlagCount } from "@/lib/db/student-parent-link-queries";
import { usePendingCertificateQueue } from "@/lib/db/admin-provider-queues";
import { findAdminNavLocation } from "@/components/admin/adminNavConfig";
import { AdminNavList } from "@/components/admin/AdminNavList";
import { AdminPageTabs } from "@/components/admin/AdminPageTabs";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useAdminNavBadges } from "@/components/admin/useAdminNavBadges";
import famyLogo from "@/assets/famy-wordmark.png";
import { AdminGlobalSearch } from "@/components/admin/AdminGlobalSearch";

/**
 * The admin frame: plum sidebar (drawer on phones), 64px top bar with global
 * search, and for list pages the title and tabs. Pages render only their content
 * (their own `px-4 py-5 sm:px-7` padding, or <AdminPage>).
 */
export function AdminShell({ children }: { children: ReactNode }) {
  return <AdminShellBody mfaPassed={false}>{children}</AdminShellBody>;
}

function AdminShellBody({ children, mfaPassed }: { children: ReactNode; mfaPassed: boolean }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const role = useMyRole();
  const rawPathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({
    select: (s) => s.location.search as Record<string, unknown>,
  });
  const isStatementPrint = /\/statement\/print\/?$/.test(rawPathname);
  const pathname = rawPathname
    .replace(/^\/admin\/provider\//, "/admin/providers/")
    .replace(/^\/admin\/customer\//, "/admin/customers/")
    .replace(/^\/admin\/price-change\//, "/admin/price-change-requests/")
    .replace(/^\/admin\/service-request\//, "/admin/service-requests/");
  const [menuOpen, setMenuOpen] = useState(false);
  // Admin RPCs 403 until the session is aal2, so the counts wait for the MFA gate.
  const queue = useAdminWorkQueueCounts({ enabled: mfaPassed });
  const studentParentFlags = useAdminStudentParentFlagCount({ enabled: mfaPassed });
  const certificates = usePendingCertificateQueue({ enabled: mfaPassed });
  const badges = useAdminNavBadges(
    queue.data,
    studentParentFlags.data ?? 0,
    certificates.data?.length ?? 0,
  );

  useEffect(() => {
    setMenuOpen(false);
  }, [rawPathname, search]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session?.user) nav({ to: "/staff", replace: true });
    })();
  }, [nav]);

  if (role.isLoading) {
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

  // Not knowing the role is not the same as not being an admin. Nothing is opened either way.
  if (readFailed(role)) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center bg-background px-4">
        <AdminQueryError message={t("common.errorTitle")} onRetry={() => void role.refetch()} />
      </div>
    );
  }

  if (role.data !== "admin") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background px-8 text-center">
        <ShieldCheck className="h-10 w-10 text-brand-text" />
        <h1 className="text-xl font-extrabold">{t("admin.layout.adminOnlyTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("admin.layout.adminOnlyBody")}</p>
        <Link to="/" className="focus-ring mt-2 text-sm font-semibold text-brand-text">
          {t("admin.layout.backToSite")}
        </Link>
      </div>
    );
  }

  const gated = (content: ReactNode) =>
    mfaPassed ? (
      content
    ) : (
      <AdminMfaGate>
        <AdminShellBody mfaPassed>{children}</AdminShellBody>
      </AdminMfaGate>
    );

  if (isStatementPrint) return gated(children);

  const location = findAdminNavLocation(pathname, search);
  const brand = (
    <Link
      to="/"
      className="focus-ring flex h-11 items-center gap-2 rounded-xl px-3 text-white"
      aria-label={t("admin.layout.backToSite")}
    >
      <img src={famyLogo} alt="Famy" className="h-5 w-auto object-contain brightness-0 invert" />
      <span className="text-[15px] font-bold">{t("admin.layout.badge")}</span>
    </Link>
  );
  const navList = (size: "desktop" | "drawer") => (
    <AdminNavList
      activeKey={location?.section.key}
      badges={badges}
      size={size}
      onNavigate={() => setMenuOpen(false)}
    />
  );

  return gated(
    <div
      data-admin-shell=""
      className="min-h-dvh bg-background text-foreground lg:grid lg:grid-cols-[248px_minmax(0,1fr)]"
    >
      <aside className="hidden bg-[var(--site-plum)] lg:block">
        {/* The sidebar never scrolls inside itself: on a very short window it scrolls with the page. */}
        <div className="px-3 py-2 [@media(min-height:680px)]:sticky [@media(min-height:680px)]:top-0">
          {brand}
          {navList("desktop")}
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-surface px-3 sm:gap-3 sm:px-7">
          <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogPrimitive.Trigger
              className="focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-background lg:hidden"
              aria-label={t("admin.layout.openMenu")}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-foreground/40" />
              <DialogPrimitive.Content
                aria-describedby={undefined}
                className="fixed inset-y-0 start-0 z-50 w-72 max-w-[85vw] overflow-y-auto bg-[var(--site-plum)] px-3 py-2"
              >
                <DialogPrimitive.Title className="sr-only">
                  {t("admin.layout.navAria")}
                </DialogPrimitive.Title>
                <div className="flex items-center justify-between gap-2">
                  {brand}
                  <DialogPrimitive.Close
                    className="focus-ring grid h-11 w-11 place-items-center rounded-xl text-white"
                    aria-label={t("admin.layout.closeMenu")}
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </DialogPrimitive.Close>
                </div>
                {navList("drawer")}
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
          <AdminGlobalSearch />
          <div className="ms-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <Link
              to="/"
              className="focus-ring hidden whitespace-nowrap rounded-lg px-2 py-1.5 text-[13px] font-bold text-muted-foreground hover:text-foreground xl:inline-flex"
            >
              {t("admin.layout.backToSite")}
            </Link>
            <LanguageToggle variant="inline" />
            <AdminChangePasswordButton />
            <button
              type="button"
              onClick={async () => {
                await supabase.auth.signOut({ scope: "local" });
                nav({ to: "/staff", replace: true });
              }}
              className="focus-ring inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[13px] font-bold text-muted-foreground hover:text-foreground"
              aria-label={t("admin.layout.signOut")}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden xl:inline">{t("admin.layout.signOut")}</span>
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1">
          {location?.isListPage ? (
            <div className="space-y-3 px-4 pt-6 sm:px-7">
              <AdminPageHeader title={t(location.section.labelKey)} />
              <AdminPageTabs section={location.section} activeTab={location.tab} badges={badges} />
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>,
  );
}
