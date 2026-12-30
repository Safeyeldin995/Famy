import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { FamyWordmark } from "@/components/famio/FamyWordmark";
import { useProviderSignOut } from "@/lib/provider/useProviderSignOut";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import "@/components/site/siteMarketing.css";

/**
 * The split frame of the auth screens (AuthLayout) for the provider application: the form in a 560px
 * column, and from 1024px a plum panel that shows the three steps and the autosave line.
 */
export function ProviderApplyLayout({
  step,
  saved,
  children,
}: {
  step: number;
  saved: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const signOut = useProviderSignOut();
  return (
    <div className="site-marketing pro-surface apply-split min-h-dvh bg-[var(--site-soft)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        className="relative hidden overflow-hidden bg-[var(--site-plum)] text-white lg:flex lg:flex-col lg:justify-between lg:px-14 lg:py-12 xl:px-20"
        aria-label={t("providerApply.wizard.header")}
      >
        <Link to="/" className="focus-ring relative flex w-fit items-center rounded-2xl">
          <FamyWordmark variant="white" size="compact" className="!h-16" />
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-[2rem] font-bold leading-[1.25] text-balance">
            {t("providerApply.wizard.header")}
          </h2>
          <ol className="mt-10 space-y-5">
            {[1, 2, 3].map((n) => {
              const state = n < step ? "done" : n === step ? "current" : "next";
              return (
                <li
                  key={n}
                  data-state={state}
                  aria-current={state === "current" ? "step" : undefined}
                  className={`flex items-center gap-4 ${state === "next" ? "opacity-60" : ""}`}
                >
                  <span
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-base font-bold ring-1 ring-white/25 ${
                      state === "done"
                        ? "bg-white text-[var(--site-plum)]"
                        : state === "current"
                          ? "bg-white/20"
                          : "bg-transparent"
                    }`}
                  >
                    {state === "done" ? <Check className="h-5 w-5" aria-hidden="true" /> : n}
                  </span>
                  <span className="text-base font-bold">
                    {t(`providerApply.wizard.step${n}Title`)}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
        <p className="relative text-sm text-white/70" aria-live="polite">
          {t(saved ? "providerApply.wizard.saved" : "providerApply.wizard.saveHint")}
        </p>
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8 lg:px-10 lg:py-6">
          <Link to="/" className="focus-ring flex items-center rounded-2xl lg:invisible">
            <FamyWordmark size="compact" className="!h-10" />
          </Link>
          <div className="flex items-center gap-2">
            <LanguageToggle variant="inline" />
            <button
              type="button"
              onClick={() => void signOut()}
              className="focus-ring min-h-12 rounded-xl px-3 text-sm font-bold"
            >
              {t("pro.profile.signOut")}
            </button>
          </div>
        </header>
        <div className="mx-auto w-full max-w-[560px] flex-1 px-4 pb-10 sm:px-6 lg:flex lg:items-center lg:pb-16">
          <div className="w-full">{children}</div>
        </div>
      </div>
    </div>
  );
}
