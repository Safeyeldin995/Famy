import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Menu, X } from "lucide-react";
import wordmark from "@/assets/famy-wordmark-240.png";
import i18n from "@/lib/i18n";
import { accountHomePath, useAccountState, useBookingEntry } from "@/lib/auth/accountRole";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import { BookingEntryLink } from "@/components/site/BookingEntryLink";
import "./siteMarketing.css";
import { siteSectionY } from "./siteStyles";

const NAV = [
  { to: "/", key: "site.nav.home" },
  { to: "/online", key: "site.nav.onlineLessons" },
  { to: "/about", key: "site.nav.about" },
  { to: "/help", key: "site.footer.help" },
  { to: "/contact", key: "site.nav.contact" },
] as const;

/**
 * Public website shell (header, footer). The account link goes to /home, /pro or /admin by role;
 * for an admin or provider it is named after their area («لوحة الإدارة», «لوحتي») and the
 * booking button is not shown (one account, one role).
 */
export function SiteLayout({
  children,
  reserveMobileBookBarSpace = false,
}: {
  children: ReactNode;
  /** Room for {@link SiteStickyBookBar} on small screens so footer links stay tappable. */
  reserveMobileBookBarSpace?: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { state, signedIn } = useAccountState();
  const entry = useBookingEntry();
  const accountTo = accountHomePath(signedIn, state);
  const accountLabel = !signedIn
    ? t("site.nav.signIn")
    : entry.kind === "workspace"
      ? t(entry.workspace.labelKey)
      : t("site.nav.account");

  useEffect(() => {
    const refreshHead = () => void router.invalidate();
    i18n.on("languageChanged", refreshHead);
    return () => i18n.off("languageChanged", refreshHead);
  }, [router]);

  return (
    <div className="site-marketing min-h-dvh">
      <header className="sticky top-0 z-50 border-b border-[color-mix(in_srgb,var(--site-line)_80%,transparent)] bg-[color-mix(in_srgb,var(--site-cream)_95%,transparent)]">
        <div className="site-section flex items-center gap-2 py-3">
          <Link to="/" className="focus-ring shrink-0" aria-label={t("common.appName")}>
            <img
              src={wordmark}
              alt={t("common.appName")}
              width={240}
              height={82}
              className="h-7 w-auto max-w-[5.5rem] object-contain md:h-8 md:max-w-[6.5rem]"
            />
          </Link>
          <nav
            className="hidden min-w-0 flex-1 items-center justify-center gap-1 md:flex"
            aria-label={t("site.nav.label")}
          >
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: true }}
                className="focus-ring inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-[var(--site-text-2)] transition-colors hover:text-[var(--site-ink)]"
                activeProps={{ className: "!text-brand-text" }}
              >
                {t(item.key)}
              </Link>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <BookingEntryLink
              workspace="hide"
              className="focus-ring hidden min-h-11 items-center rounded-full bg-[var(--site-pink)] px-4 text-sm font-bold text-white sm:inline-flex"
            >
              {t("site.hero.startBooking")}
            </BookingEntryLink>
            <Link
              to={accountTo}
              data-testid="site-account-link"
              className="focus-ring inline-flex min-h-11 items-center rounded-full border border-[var(--site-line)] px-3 text-sm font-bold text-[var(--site-ink)] transition-colors hover:text-brand-text"
            >
              {accountLabel}
            </Link>
            <LanguageToggle variant="inline" />
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={t("site.nav.menu")}
              className="focus-ring grid h-11 w-11 place-items-center rounded-full md:hidden"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {open ? (
          <nav
            className="site-section border-t border-[var(--site-line)] py-3 md:hidden"
            aria-label={t("site.nav.label")}
          >
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                activeOptions={{ exact: true }}
                className="focus-ring flex min-h-11 items-center rounded-2xl px-2 text-base font-bold"
                activeProps={{ className: "text-brand-text" }}
              >
                {t(item.key)}
              </Link>
            ))}
            <Link
              to={accountTo}
              onClick={() => setOpen(false)}
              className="focus-ring mt-2 flex min-h-11 items-center rounded-2xl px-2 text-base font-bold"
            >
              {accountLabel}
            </Link>
            <BookingEntryLink
              workspace="hide"
              onClick={() => setOpen(false)}
              className="focus-ring mt-2 flex min-h-11 items-center justify-center rounded-full bg-[var(--site-pink)] px-4 text-base font-bold text-white"
            >
              {t("site.hero.startBooking")}
            </BookingEntryLink>
          </nav>
        ) : null}
      </header>

      <main className="pb-20 md:pb-0">{children}</main>

      <footer
        className={`bg-[var(--site-plum)] text-white ${
          reserveMobileBookBarSpace ? "pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0" : ""
        }`}
      >
        <div className="site-section grid grid-cols-2 gap-8 py-12 md:grid-cols-3 md:gap-10">
          <div className="col-span-2 space-y-3 md:col-span-1">
            <img
              src={wordmark}
              alt={t("common.appName")}
              width={240}
              height={82}
              loading="lazy"
              decoding="async"
              className="h-9 w-auto max-w-[7rem] object-contain brightness-0 invert"
            />
            <p className="site-small max-w-sm text-white/75">{t("site.footer.tagline")}</p>
          </div>
          <div>
            <h2 className="text-sm font-bold">{t("site.footer.company")}</h2>
            <ul className="mt-3 space-y-1">
              {NAV.slice(1).map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="focus-ring inline-flex min-h-11 items-center text-sm text-white/75 hover:text-white"
                  >
                    {t(item.key)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-sm font-bold">{t("site.footer.legal")}</h2>
            <ul className="mt-3 space-y-1">
              <li>
                <Link
                  to="/terms"
                  className="focus-ring inline-flex min-h-11 items-center text-sm text-white/75 hover:text-white"
                >
                  {t("profile.terms")}
                </Link>
              </li>
              <li>
                <Link
                  to="/privacy"
                  className="focus-ring inline-flex min-h-11 items-center text-sm text-white/75 hover:text-white"
                >
                  {t("profile.privacy")}
                </Link>
              </li>
              <li>
                <Link
                  to="/data-deletion"
                  className="focus-ring inline-flex min-h-11 items-center text-sm text-white/75 hover:text-white"
                >
                  {t("site.footer.dataDeletion")}
                </Link>
              </li>
              <li>
                <Link
                  to="/account/delete"
                  className="focus-ring inline-flex min-h-11 items-center text-sm text-white/75 hover:text-white"
                >
                  {t("site.footer.deleteAccount")}
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <p className="site-section site-small py-5 text-white/60">
            © <span dir="ltr">{new Date().getFullYear()}</span> {t("site.footer.rights")}
          </p>
        </div>
      </footer>
    </div>
  );
}

/** Centered content width used by every site section. */
export function SiteSection({
  children,
  className = "",
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`site-section ${className}`.trim()}>
      {children}
    </section>
  );
}

export function SitePageHero({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="max-w-3xl">
      <h1 className="site-h1">{title}</h1>
      {lead ? <p className="site-body mt-4">{lead}</p> : null}
    </div>
  );
}
