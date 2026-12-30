import { Link } from "@tanstack/react-router";
import { ChevronRight, ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { proPath } from "@/lib/provider/proPath";
import type { VisibilityGroup } from "@/lib/provider/proHomeModel";

export const homeCard = "rounded-[20px] border border-border bg-white p-5";
export const homeBtn =
  "focus-ring inline-flex min-h-12 w-full items-center justify-center rounded-full bg-brand px-5 text-base font-extrabold text-brand-foreground";

export function HomeCard({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <section className={homeCard} aria-label={label}>
      {children}
    </section>
  );
}

export function Pill({ tone, children }: { tone: "wait" | "ok"; children: ReactNode }) {
  return (
    <span
      className={`inline-flex min-h-7 items-center rounded-full px-3 text-pro-13 font-bold ${tone === "ok" ? "bg-[#e8f7f0] text-success" : "bg-[#fff4e2] text-[#b46b00]"}`}
    >
      {children}
    </span>
  );
}

export function ProHomeHello({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const { t } = useTranslation();
  const first = name.trim().split(/\s+/)[0];
  return (
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-pro-22 font-extrabold">
        {t("providerApply.pending.hello", { name: first })}
      </h1>
      <ProfileAvatar src={avatarUrl} name={name} className="h-11 w-11 rounded-full" />
    </div>
  );
}

/**
 * «حدد مواعيد عملك»: the applicant has no working hours (the default save after
 * submit failed). Shown under review and when changes are requested, as on mobile.
 */
export function HoursMissingNotice() {
  const { t } = useTranslation();
  return (
    <HomeCard>
      <div role="status" data-testid="apply-hours-missing">
        <h2 className="text-pro-18 font-extrabold">
          {t("providerApply.submitted.hoursMissingTitle")}
        </h2>
        <p className="mt-2 text-base leading-relaxed">
          {t("providerApply.submitted.hoursMissingBody")}
        </p>
        <Link
          to={proPath("/pro/setup/hours") as "/pro"}
          data-testid="apply-hours-set"
          className="focus-ring mt-3 inline-flex min-h-12 items-center rounded-full bg-brand px-5 text-base font-extrabold text-brand-foreground"
        >
          {t("providerApply.submitted.hoursMissingAction")}
        </Link>
      </div>
    </HomeCard>
  );
}

/** Under review: one status block, nothing required, 3-step tracker, help row. */
/** `hoursMissing`: no working hours saved (the default hours failed after submit). */
export function ReviewBlock({ hoursMissing = false }: { hoursMissing?: boolean } = {}) {
  const { t } = useTranslation();
  const steps = ["trackSent", "trackReview", "trackStart"] as const;
  return (
    <>
      <HomeCard>
        <div role="status">
          <Pill tone="wait">{t("proHome.reviewPill")}</Pill>
          <h2 className="mt-3 text-pro-22 font-extrabold">{t("proHome.reviewTitle")}</h2>
          <p className="mt-2 text-base leading-relaxed">{t("proHome.reviewBody")}</p>
          <p className="mt-2 text-pro-16 font-bold text-success">{t("proHome.nothingNow")}</p>
        </div>
        <ol className="mt-5 grid grid-cols-3 gap-2" aria-label={t("proHome.reviewTitle")}>
          {steps.map((s, i) => (
            <li key={s} className="min-w-0 text-center" aria-current={i === 1 ? "step" : undefined}>
              <div className={`h-1.5 rounded-full ${i <= 1 ? "bg-brand" : "bg-border"}`} />
              <span
                className={`mt-2 block text-pro-13 ${i === 1 ? "font-extrabold" : "text-muted-foreground"}`}
              >
                {t(`proHome.${s}`)}
              </span>
            </li>
          ))}
        </ol>
      </HomeCard>
      {hoursMissing ? (
        <HoursMissingNotice />
      ) : (
        <HomeCard>
          <Link
            to={proPath("/pro/setup/hours") as "/pro"}
            className="focus-ring flex min-h-14 items-center justify-between gap-3"
          >
            <span>
              <span className="block text-base font-extrabold">{t("proHome.prepareTitle")}</span>
              <span className="block text-pro-13 text-muted-foreground">
                {t("proHome.prepareBody")}
              </span>
            </span>
            <span className="shrink-0 text-pro-13 font-extrabold text-brand-text">
              {t("proHome.hoursRow")}
            </span>
          </Link>
        </HomeCard>
      )}
      <HelpRow to={proPath("/pro/support")} />
    </>
  );
}

export function HelpRow({ to }: { to: string }) {
  const { t, i18n } = useTranslation();
  const Chev = i18n.dir() === "rtl" ? ChevronLeft : ChevronRight;
  return (
    <HomeCard>
      <Link
        to={to as "/pro"}
        className="focus-ring flex min-h-14 items-center justify-between gap-3"
      >
        <span>
          <span className="block text-base font-extrabold">{t("proHome.helpTitle")}</span>
          <span className="block text-pro-13 text-muted-foreground">{t("proHome.helpBody")}</span>
        </span>
        <Chev size={20} aria-hidden="true" />
      </Link>
    </HomeCard>
  );
}

/** Approved but hidden: one sentence per grouped reason, services once as chips, one button. */
export function VisibilityGroups({
  soft,
  groups,
}: {
  groups: Array<VisibilityGroup & { primary?: boolean }>;
  soft?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const Chev = i18n.dir() === "rtl" ? ChevronLeft : ChevronRight;
  return (
    <ul className="m-0 grid list-none gap-0 p-0">
      {groups.map((g) => (
        <li key={g.id} className="border-t border-border py-4 first:border-t-0 first:pt-0">
          <p className="text-base font-bold">{t(g.titleKey)}</p>
          {g.bodyKey ? (
            <p className="mt-1 text-pro-13 text-muted-foreground">{t(g.bodyKey)}</p>
          ) : null}
          {g.owner === "famy" && g.id !== "zone" && g.id !== "paused" ? (
            <p className="mt-1">
              <Pill tone="wait">{t("proHome.inReview")}</Pill>
            </p>
          ) : null}
          {g.services.length ? (
            <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
              {g.services.map((s) => (
                <li key={s} className="rounded-full bg-surface-2 px-3 py-1 text-pro-13 font-bold">
                  {s}
                </li>
              ))}
            </ul>
          ) : null}
          {g.button && g.primary && !soft ? (
            <Link
              to={proPath(g.button.to.split("?")[0]) as "/pro"}
              search={
                (g.button.to.includes("?")
                  ? Object.fromEntries(new URLSearchParams(g.button.to.split("?")[1]))
                  : undefined) as never
              }
              className={`${homeBtn} mt-3`}
            >
              {t(g.button.labelKey)}
            </Link>
          ) : g.button ? (
            <Link
              to={proPath(g.button.to.split("?")[0]) as "/pro"}
              search={
                (g.button.to.includes("?")
                  ? Object.fromEntries(new URLSearchParams(g.button.to.split("?")[1]))
                  : undefined) as never
              }
              className="focus-ring mt-2 flex min-h-12 items-center justify-between gap-3 text-base font-extrabold"
            >
              <span>{t(g.button.labelKey)}</span>
              <Chev size={20} aria-hidden="true" />
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
