import { useOnlineCancellationPolicyValues } from "@/lib/online/useOnlineCancellationPolicy";
import { createFileRoute, Link } from "@tanstack/react-router";
import { siteHead, siteLanguage } from "@/lib/site/seo";
import { useTranslation } from "react-i18next";
import { BadgeCheck, CalendarClock, CreditCard, Wallet } from "lucide-react";
import {
  ConfirmationTimelineFragment,
  DateTimeGridFragment,
  JoinFragment,
  TutorRowFragment,
} from "@/components/online/OnlineLandingV5";
import { ONLINE_WEB_ROUTE_IDS } from "@/lib/web/onlineWebSurface";
import { ICON_STROKE } from "@/lib/icons/constants";
import { useAuth } from "@/lib/auth/useAuth";
import { useAccountState, useBookingEntry } from "@/lib/auth/accountRole";
import { useMyProvider } from "@/lib/db/provider-queries";
import { OnlineStudentHome, OnlineTutorHome } from "@/components/online/OnlineHomeDashboards";
import {
  OnlineCurriculaGrid,
  OnlineLandingFaq,
  OnlineTutorRecruit,
} from "@/components/online/OnlineLandingSections";
import {
  LANDING_SERVICE_ACCENTS,
  LANDING_SERVICE_COLORS,
} from "@/components/site/landingServiceColors";
import { v5Card } from "@/lib/web/v5Classes";

export const Route = createFileRoute("/online/")({
  head: ({ matches }) =>
    siteHead(
      "/online",
      {
        ar: {
          title: "حصص أونلاين | فامي",
          description:
            "احجز حصة تحفيظ قرآن أو لغة أونلاين مع محفظي فامي ومدرسيها الموثوقين من الهاتف أو الكمبيوتر، في كل مصر",
        },
        en: {
          title: "Online lessons | Famy",
          description:
            "Book live online Quran memorization or language lessons with verified Famy teachers from your phone or computer.",
        },
      },
      siteLanguage(matches),
    ),
  component: OnlineHome,
});

const STEPS = [
  { key: "step1", Arts: [TutorRowFragment, DateTimeGridFragment] },
  { key: "step2", Arts: [ConfirmationTimelineFragment] },
  { key: "step3", Arts: [JoinFragment] },
] as const;

const WHY = [
  { key: "whyVerified", Icon: BadgeCheck, service: "quran" },
  { key: "whyPayment", Icon: CreditCard, service: "languages" },
  { key: "whyCancel", Icon: CalendarClock, service: "babysitting" },
  { key: "whyRefund", Icon: Wallet, service: "elderly-care" },
] as const;

function OnlineHome() {
  const { t } = useTranslation();
  const cancelPolicyValues = useOnlineCancellationPolicyValues();
  const { isAuthenticated, loading } = useAuth();
  const { state: account } = useAccountState();
  const entry = useBookingEntry();

  const myProviderQ = useMyProvider();
  const isTutor = isAuthenticated && Boolean(myProviderQ.data?.id);
  // One account, one role: an admin (or a provider without a tutor profile) reads this page
  // without any booking button; its main button leads to the account's own area.
  const cannotBook = entry.kind === "workspace" || entry.kind === "none";
  // Signed in, roles not read yet: keep the booking sections out until we know who it is.
  const hideBookingSections = cannotBook || entry.kind === "pending";
  // The primary action follows the session: browse (student and visitor) or
  // requests (tutor). Visitors browse tutors without an account and sign in only
  // when they ask for a lesson (#719).
  const primary = !isAuthenticated
    ? {
        to: ONLINE_WEB_ROUTE_IDS.tutors,
        search: undefined,
        label: t("onlineWeb.home.browseTutors"),
      }
    : isTutor
      ? {
          to: ONLINE_WEB_ROUTE_IDS.providerRequests,
          search: undefined,
          label: t("onlineWeb.home.tutorRequests"),
        }
      : {
          to: ONLINE_WEB_ROUTE_IDS.tutors,
          search: undefined,
          label: t("onlineWeb.home.browseTutors"),
        };
  const secondary = !isAuthenticated
    ? {
        to: ONLINE_WEB_ROUTE_IDS.login,
        search: { returnTo: undefined },
        label: t("onlineWeb.home.signIn"),
      }
    : isTutor
      ? {
          to: ONLINE_WEB_ROUTE_IDS.providerLessons,
          search: undefined,
          label: t("onlineWeb.home.tutorLessons"),
        }
      : { to: ONLINE_WEB_ROUTE_IDS.lessons, search: undefined, label: t("onlineWeb.nav.lessons") };
  const sessionSettled =
    !loading && (!isAuthenticated || (!myProviderQ.isLoading && account !== "loading"));

  const primaryCta =
    sessionSettled && cannotBook ? (
      entry.kind === "workspace" ? (
        <Link
          to={entry.workspace.to}
          className="site-btn-primary"
          data-testid="account-workspace-entry"
        >
          {t(entry.workspace.labelKey)}
        </Link>
      ) : null
    ) : sessionSettled ? (
      <Link to={primary.to} search={primary.search as never} className="site-btn-primary">
        {primary.label}
      </Link>
    ) : (
      <button type="button" className="site-btn-primary opacity-50" disabled aria-busy="true">
        {t("common.loading")}
      </button>
    );

  const ctas = (
    <div className="flex flex-wrap gap-3">
      {primaryCta}
      {sessionSettled && !cannotBook ? (
        <Link to={secondary.to} search={secondary.search as never} className="site-btn-secondary">
          {secondary.label}
        </Link>
      ) : null}
    </div>
  );

  if (sessionSettled && isTutor && myProviderQ.data?.id) {
    return (
      <div className="space-y-12">
        <OnlineTutorHome providerId={myProviderQ.data.id} />
        <OnlineLandingFaq />
      </div>
    );
  }

  if (sessionSettled && isAuthenticated && !cannotBook) {
    return (
      <div className="space-y-12 lg:space-y-14">
        <OnlineStudentHome />
        <OnlineCurriculaGrid signedIn />
        <OnlineLandingFaq />
      </div>
    );
  }

  return (
    <div className="space-y-14 lg:space-y-20">
      <section className="space-y-6 py-4 text-center sm:py-8">
        <h1 className="site-h1 mx-auto max-w-3xl text-balance text-[var(--site-ink)]">
          {t("onlineWeb.home.title")}
        </h1>
        <p className="site-body mx-auto max-w-xl text-[var(--site-text-2)]">
          {t("onlineWeb.home.lead")}
        </p>
        <div className="flex justify-center">{ctas}</div>
      </section>

      <section className="space-y-6">
        <h2 className="text-pro-22 font-extrabold text-[var(--site-ink)]">
          {t("onlineWeb.home.howTitle")}
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map(({ key, Arts }, i) => (
            <li key={key} className={`flex min-w-0 flex-col items-start gap-3 p-5 ${v5Card}`}>
              <div className="w-full space-y-2">
                {Arts.map((Art, n) => (
                  <Art key={n} />
                ))}
              </div>
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--site-pink)] text-pro-13 font-bold text-white">
                {i + 1}
              </span>
              <h3 className="text-pro-16 font-bold text-[var(--site-ink)]">
                {t(`onlineWeb.home.${key}Title`)}
              </h3>
              <p className="text-pro-14 leading-relaxed text-[var(--site-text-2)]">
                {t(`onlineWeb.home.${key}Body`)}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-6">
        <h2 className="text-pro-22 font-extrabold text-[var(--site-ink)]">
          {t("onlineWeb.home.whyTitle")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WHY.map(({ key, Icon, service }) => (
            <div key={key} className={`min-w-0 space-y-3 p-6 ${v5Card}`}>
              <span
                className="inline-flex h-11 w-11 items-center justify-center rounded-2xl"
                style={{
                  background: LANDING_SERVICE_COLORS[service],
                  color: LANDING_SERVICE_ACCENTS[service],
                }}
              >
                <Icon className="h-5 w-5" strokeWidth={ICON_STROKE} aria-hidden="true" />
              </span>
              <h3 className="text-pro-16 font-bold text-[var(--site-ink)]">
                {t(`onlineWeb.home.${key}Title`)}
              </h3>
              <p className="text-pro-14 leading-relaxed text-[var(--site-text-2)]">
                {t(`onlineWeb.home.${key}Body`, cancelPolicyValues)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {hideBookingSections ? null : <OnlineCurriculaGrid signedIn={false} />}

      <OnlineLandingFaq />

      {hideBookingSections ? null : <OnlineTutorRecruit />}

      {hideBookingSections ? null : (
        <section className="rounded-[1.375rem] bg-[image:var(--site-brand-gradient)] p-6 text-white sm:p-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-2">
              <h2 className="text-pro-22 font-extrabold">{t("onlineWeb.home.ctaTitle")}</h2>
              <p className="text-pro-16 opacity-90">{t("onlineWeb.home.ctaBody")}</p>
            </div>
            <div className="shrink-0">
              {sessionSettled ? (
                <Link
                  to={primary.to}
                  search={primary.search as never}
                  className="site-btn-secondary border-white"
                >
                  {primary.label}
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  aria-busy="true"
                  className="site-btn-secondary border-white opacity-50"
                >
                  {primary.label}
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
