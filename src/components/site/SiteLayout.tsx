import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Menu, X } from "lucide-react";
import wordmark from "@/assets/famy-wordmark-240.png";
import i18n from "@/lib/i18n";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import { StoreBadges } from "./StoreBadges";
import { siteBody, sitePageBg, siteSubpageTitle } from "./siteStyles";

const NAV = [
  { to: "/", key: "site.nav.home" },
  { to: "/online", key: "site.nav.onlineLessons" },
  { to: "/about", key: "site.nav.about" },
  { to: "/help", key: "site.footer.help" },
  { to: "/contact", key: "site.nav.contact" },
] as const;

/** Public website shell (header, footer). The app itself lives under /app. */
export function SiteLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const refreshHead = () => void router.invalidate();
    i18n.on("languageChanged", refreshHead);
    return () => i18n.off("languageChanged", refreshHead);
  }, [router]);

  return (
    <div className={`min-h-dvh ${sitePageBg} text-foreground`}>
      <header className="pointer-events-none sticky top-0 z-50 px-3 pt-3 md:px-5 md:pt-4">
        <div className="pointer-events-auto mx-auto flex max-w-4xl items-center gap-1 rounded-full border border-border/40 bg-white/80 px-2 py-1.5 shadow-[0_12px_40px_-12px_rgba(20,12,18,0.2)] backdrop-blur-xl md:gap-2 md:px-3 md:py-2">
          <a
            href="#download"
            className="focus-ring hidden shrink-0 rounded-full bg-brand px-3.5 py-2 text-pro-12 font-extrabold text-brand-foreground sm:inline-flex md:px-4 md:text-pro-13"
          >
            {t("site.nav.downloadApp")}
          </a>
          <Link to="/" className="focus-ring shrink-0 px-2" aria-label={t("common.appName")}>
            <img
              src={wordmark}
              alt={t("common.appName")}
              width={240}
              height={82}
              className="h-7 w-auto max-w-[5.5rem] object-contain md:h-8 md:max-w-[6.5rem]"
            />
          </Link>
          <nav
            className="hidden min-w-0 flex-1 items-center justify-center gap-0.5 md:flex"
            aria-label={t("site.nav.label")}
          >
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: true }}
                className="focus-ring inline-flex min-h-9 items-center rounded-full px-3 text-pro-13 font-bold text-muted-foreground transition-colors hover:text-foreground"
                activeProps={{ className: "!text-brand" }}
              >
                {t(item.key)}
              </Link>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <LanguageToggle variant="inline" />
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={t("site.nav.menu")}
              className="focus-ring grid h-9 w-9 place-items-center rounded-full md:hidden"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {open ? (
          <nav
            className="pointer-events-auto mx-auto mt-2 max-w-4xl rounded-3xl border border-border/50 bg-white/95 p-3 shadow-lg backdrop-blur-xl md:hidden"
            aria-label={t("site.nav.label")}
          >
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                activeOptions={{ exact: true }}
                className="focus-ring flex min-h-11 items-center rounded-2xl px-3 text-pro-15 font-bold"
                activeProps={{ className: "text-brand" }}
              >
                {t(item.key)}
              </Link>
            ))}
            <a
              href="#download"
              onClick={() => setOpen(false)}
              className="focus-ring mt-2 flex min-h-11 items-center justify-center rounded-full bg-brand px-4 text-pro-14 font-extrabold text-brand-foreground"
            >
              {t("site.nav.downloadApp")}
            </a>
          </nav>
        ) : null}
      </header>

      <main>{children}</main>

      <footer className="border-t border-border/50 bg-surface-2/80">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-8 px-5 py-12 md:grid-cols-[1.4fr_1fr_1fr] md:gap-10">
          <div className="col-span-2 space-y-3 md:col-span-1">
            <img
              src={wordmark}
              alt={t("common.appName")}
              width={240}
              height={82}
              loading="lazy"
              decoding="async"
              className="h-9 w-auto max-w-[7rem] object-contain"
            />
            <p className={`max-w-sm ${siteBody}`}>{t("site.footer.tagline")}</p>
            <StoreBadges />
          </div>
          <div>
            <h2 className="text-pro-14 font-extrabold">{t("site.footer.company")}</h2>
            <ul className="mt-3 space-y-1">
              {NAV.slice(1).map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="focus-ring inline-flex min-h-10 items-center text-pro-14 text-muted-foreground hover:text-foreground"
                  >
                    {t(item.key)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-pro-14 font-extrabold">{t("site.footer.legal")}</h2>
            <ul className="mt-3 space-y-1">
              <li>
                <Link
                  to="/content/$key"
                  params={{ key: "terms" }}
                  className="focus-ring inline-flex min-h-10 items-center text-pro-14 text-muted-foreground hover:text-foreground"
                >
                  {t("profile.terms")}
                </Link>
              </li>
              <li>
                <Link
                  to="/content/$key"
                  params={{ key: "privacy" }}
                  className="focus-ring inline-flex min-h-10 items-center text-pro-14 text-muted-foreground hover:text-foreground"
                >
                  {t("profile.privacy")}
                </Link>
              </li>
              <li>
                <Link
                  to="/account/delete"
                  className="focus-ring inline-flex min-h-10 items-center text-pro-14 text-muted-foreground hover:text-foreground"
                >
                  {t("site.footer.deleteAccount")}
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-border/50">
          <p className="mx-auto max-w-6xl px-5 py-5 text-pro-12 text-muted-foreground">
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
    <section id={id} className={`mx-auto max-w-6xl px-5 ${className}`}>
      {children}
    </section>
  );
}

export function SitePageHero({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="max-w-3xl">
      <h1 className={siteSubpageTitle}>{title}</h1>
      {lead ? <p className={`mt-4 ${siteBody}`}>{lead}</p> : null}
    </div>
  );
}
