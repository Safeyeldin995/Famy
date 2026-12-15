import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BadgeCheck, ChevronLeft, Headphones, ShieldCheck } from "lucide-react";
import { FamyWordmark } from "@/components/famio/FamyWordmark";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import "@/components/site/siteMarketing.css";

const PROVIDER_POINTS = [
  { icon: BadgeCheck, title: "auth.providerPanelOneTitle", body: "auth.providerPanelOneBody" },
  { icon: ShieldCheck, title: "auth.providerPanelTwoTitle", body: "auth.providerPanelTwoBody" },
  { icon: Headphones, title: "auth.providerPanelThreeTitle", body: "auth.providerPanelThreeBody" },
] as const;

const TRUST_POINTS = [
  { icon: BadgeCheck, title: "auth.brandTrustVerifiedTitle", body: "auth.brandTrustVerifiedBody" },
  { icon: ShieldCheck, title: "auth.brandTrustPaymentTitle", body: "auth.brandTrustPaymentBody" },
  { icon: Headphones, title: "auth.brandTrustSupportTitle", body: "auth.brandTrustSupportBody" },
] as const;

/** The online-lessons area already has its own site header, so auth screens there stay a plain card. */
function useEmbeddedInOnlineWeb(): boolean {
  const path = useRouterState({ select: (s) => s.location?.pathname ?? "" });
  return path === "/online" || path.startsWith("/online/") || path.startsWith("/preview/online");
}

/** Shared white card used by every auth form (v5 card: 22px radius, soft shadow). */
export const authCardClass =
  "w-full max-w-[440px] rounded-[1.375rem] bg-white p-6 shadow-[var(--site-card-shadow)] ring-1 ring-[var(--site-line)] sm:p-8";

/**
 * One responsive frame for sign-in, sign-up, code, password and reset screens.
 * Desktop (lg and up): plum brand panel next to a centered form card.
 * Tablet and phone: a compact brand header above a centered form card.
 * Direction follows the page (RTL or LTR) through logical CSS properties.
 */
export function AuthLayout({
  children,
  className = "",
  audience = "customer",
}: {
  children: ReactNode;
  className?: string;
  audience?: "customer" | "provider";
}) {
  const { t } = useTranslation();
  const embedded = useEmbeddedInOnlineWeb();

  if (embedded) {
    return (
      <div className="site-marketing flex w-full justify-center px-4 py-8 sm:py-12">
        <div className={`${authCardClass} ${className}`}>{children}</div>
      </div>
    );
  }

  return (
    <div className="site-marketing pro-surface min-h-dvh bg-[var(--site-soft)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        className="relative hidden overflow-hidden bg-[var(--site-plum)] text-white lg:flex lg:flex-col lg:justify-between lg:px-14 lg:py-12 xl:px-20"
        aria-label={t("common.appName")}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-[image:var(--site-brand-gradient)] opacity-50 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -start-24 h-[24rem] w-[24rem] rounded-full bg-[var(--site-pink)] opacity-20 blur-3xl"
        />
        <Link to="/" className="focus-ring relative flex w-fit items-center rounded-2xl">
          <FamyWordmark variant="white" size="compact" className="!h-16" />
        </Link>

        <div className="relative max-w-md">
          <h2 className="text-[2.25rem] font-bold leading-[1.25] text-balance">
            {t(audience === "provider" ? "auth.providerPanelTagline" : "auth.brandTagline")}
          </h2>
          <ul className="mt-10 space-y-6">
            {(audience === "provider" ? PROVIDER_POINTS : TRUST_POINTS).map(
              ({ icon: Icon, title, body }) => (
                <li key={title} className="flex items-start gap-4">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/10 text-[var(--site-pink-tint)] ring-1 ring-white/15">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <span className="block">
                    <span className="block text-base font-bold">{t(title)}</span>
                    <span className="mt-1 block text-sm leading-6 text-white/70">{t(body)}</span>
                  </span>
                </li>
              ),
            )}
          </ul>
        </div>

        <div aria-hidden="true" />
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="relative flex items-center justify-between gap-3 px-5 py-4 sm:px-8 lg:px-10 lg:py-6">
          {/* Compact brand header for tablet and phone. */}
          <Link
            to="/"
            aria-label={t("auth.backHome")}
            className="focus-ring flex items-center gap-2.5 rounded-2xl lg:hidden"
          >
            <FamyWordmark size="compact" className="!h-10" />
          </Link>
          <Link
            to="/"
            className="focus-ring hidden min-h-11 items-center gap-1 rounded-full px-2 text-sm font-bold text-[var(--site-text-2)] hover:text-[var(--site-pink)] lg:inline-flex"
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            {t("auth.backHome")}
          </Link>
          <LanguageToggle variant="inline" />
        </header>
        <main className="flex flex-1 items-start justify-center px-4 pb-10 pt-2 sm:px-6 lg:items-center lg:pb-16">
          <div className={`${authCardClass} ${className}`}>{children}</div>
        </main>
      </div>
    </div>
  );
}

/** Title and subtitle block shared by auth forms. */
export function AuthHeading({
  title,
  subtitle,
  icon,
  titleTestId,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  titleTestId?: string;
}) {
  return (
    <div className="space-y-2">
      {icon ? (
        <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-[var(--site-pink-tint)] text-[var(--site-pink)]">
          {icon}
        </div>
      ) : null}
      <h1
        data-testid={titleTestId}
        className="text-[1.625rem] font-bold leading-tight text-[var(--site-ink)] text-balance sm:text-[1.875rem]"
      >
        {title}
      </h1>
      {subtitle ? (
        <p className="text-pro-14 font-medium leading-relaxed text-[var(--site-text-2)]">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

/** Customer / provider switch for sign-up (v5 segmented control). */
export function AuthRoleSwitch({
  value,
  onChange,
  disabled,
}: {
  value: "customer" | "provider";
  onChange: (role: "customer" | "provider") => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const tab = (active: boolean) =>
    `focus-ring min-h-11 flex-1 rounded-full px-4 text-pro-14 font-bold transition-colors ${
      active
        ? "bg-white text-[var(--site-pink)] shadow-sm"
        : "text-[var(--site-text-2)] hover:text-[var(--site-ink)]"
    }`;
  return (
    <div
      role="group"
      aria-label={t("auth.switchRoleLabel")}
      className="flex gap-1 rounded-full bg-[var(--site-soft)] p-1 ring-1 ring-[var(--site-line)]"
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === "customer"}
        onClick={() => onChange("customer")}
        className={tab(value === "customer")}
      >
        {t("auth.roleCustomer")}
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === "provider"}
        onClick={() => onChange("provider")}
        className={tab(value === "provider")}
      >
        {t("auth.roleProvider")}
      </button>
    </div>
  );
}

export const authFieldClass =
  "flex h-14 items-center rounded-2xl border border-[var(--site-line)] bg-[var(--site-soft)] transition-colors focus-within:border-[var(--site-pink)] focus-within:ring-2 focus-within:ring-[color-mix(in_srgb,var(--site-pink)_15%,transparent)]";
