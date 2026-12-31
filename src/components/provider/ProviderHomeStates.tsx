import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { QueryError } from "@/components/famio/QueryError";
import { ProviderRequestCard } from "@/components/provider/ProviderRequestCard";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import {
  HelpRow,
  HomeCard,
  ProHomeHello,
  VisibilityGroups,
  homeBtn,
} from "@/components/provider/ProviderHome";
import { proPath } from "@/lib/provider/proPath";
import { formatDate, formatTime } from "@/lib/format";
import { formatEGP } from "@/lib/utils";
import { providerUpcomingBookingSubtitle } from "@/lib/provider/providerUpcomingPayment";
import type { BookingExpirySettings } from "@/lib/booking/pending-expiry";
import type { ProState, VisibilityGroup } from "@/lib/provider/proHomeModel";

type Booking = {
  id: string;
  start_at: string;
  status?: string | null;
  status_changed_at?: string | null;
  customer?: { full_name?: string; avatar_url?: string } | null;
  service?: { name_ar?: string; name_en?: string } | null;
  service_mode?: string | null;
  provider_payment?: {
    status?: string | null;
    payment_method_type?: string | null;
    reviewed_at?: string | null;
    receipt_rejected_at?: string | null;
  } | null;
  provider_payments_loaded?: boolean;
};

export type ApprovedHomeProps = {
  state: Exclude<ProState, "review" | "changes">;
  name: string;
  avatarUrl?: string;
  visibleCount: number;
  headlineKey?: string | null;
  groups: Array<VisibilityGroup & { primary?: boolean }>;
  bookingsError?: boolean;
  onRetry?: () => void;
  request?: Booking & Record<string, unknown>;
  upcoming: Booking[];
  monthNet: number;
  lang: "ar" | "en";
  /** Admin reason (review_reason_public) for rejected and suspended accounts. */
  reason?: string | null;
  vacation?: boolean;
  paymentDeadlineSettings?: BookingExpirySettings;
};

/** Home for draft, approved (visible or not) and suspended providers. At most 3 cards, one pink button. */
export function ProviderHomeStates(p: ApprovedHomeProps) {
  const { t } = useTranslation();
  if (p.state === "draft")
    return (
      <Wrap name={p.name} avatarUrl={p.avatarUrl}>
        <HomeCard>
          <h2 className="text-pro-22 font-extrabold">{t("proHome.draftTitle")}</h2>
          <p className="mt-3 text-base">{t("proHome.draftBody")}</p>
          <Link to={proPath("/pro/apply") as "/pro/apply"} className={`${homeBtn} mt-4`}>
            {t("proHome.draftBtn")}
          </Link>
        </HomeCard>
      </Wrap>
    );
  if (p.state === "rejected")
    return (
      <Wrap name={p.name} avatarUrl={p.avatarUrl}>
        <HomeCard>
          <h2 role="status" className="text-pro-22 font-extrabold">
            {t("proHome.rejectedTitle")}
          </h2>
          <p className="mt-2 text-base">
            {t(p.reason ? "proHome.rejectedBodyReason" : "proHome.rejectedBody")}
          </p>
          {p.reason ? (
            <p className="mt-3 rounded-xl bg-surface-2 p-3 text-base">
              <b className="block text-pro-13 text-muted-foreground">{t("proHome.famyReason")}</b>
              {p.reason}
            </p>
          ) : null}
          <Link to={proPath("/pro/support") as "/pro"} className={`${homeBtn} mt-4`}>
            {t("proHome.contactSupport")}
          </Link>
        </HomeCard>
      </Wrap>
    );
  if (p.state === "suspended")
    return (
      <Wrap name={p.name} avatarUrl={p.avatarUrl}>
        <HomeCard>
          <h2 role="status" className="text-pro-22 font-extrabold">
            {t("proHome.suspendedTitle")}
          </h2>
          <p className="mt-2 text-base">
            {t(p.reason ? "proHome.suspendedBodyReason" : "proHome.suspendedBody")}
          </p>
          {p.reason ? (
            <p className="mt-3 rounded-xl bg-surface-2 p-3 text-base">
              <b className="block text-pro-13 text-muted-foreground">{t("proHome.famyReason")}</b>
              {p.reason}
            </p>
          ) : null}
          <Link to={proPath("/pro/support") as "/pro"} className={`${homeBtn} mt-4`}>
            {t("proHome.contactSupport")}
          </Link>
        </HomeCard>
      </Wrap>
    );
  const visible = p.visibleCount > 0;
  const hasRequest = !!p.request;
  const gapGroups = visible && p.groups.length ? p.groups : [];
  return (
    <Wrap name={p.name} avatarUrl={p.avatarUrl}>
      {p.bookingsError ? (
        <QueryError compact onRetry={() => p.onRetry?.()} />
      ) : hasRequest ? (
        <ProviderRequestCard booking={p.request as never} />
      ) : visible ? (
        <HomeCard>
          <p className="text-base font-bold">{t("proHome.noRequests")}</p>
        </HomeCard>
      ) : null}
      {!visible ? (
        <HomeCard>
          <h2 role="status" className="text-pro-22 font-extrabold">
            {t(p.vacation ? "proHome.vacationTitle" : "proHome.notVisibleTitle")}
          </h2>
          {p.vacation ? <p className="mt-2 text-base">{t("proHome.vacationBody")}</p> : null}
          <div className="mt-4">
            <VisibilityGroups groups={p.groups} soft={hasRequest} />
          </div>
          {!p.groups.length ? (
            <p className="mt-2 text-base">{t("proHome.reviewingServices")}</p>
          ) : null}
        </HomeCard>
      ) : (
        <>
          <div role="status">
            <h2 className="text-pro-18 font-extrabold text-success">
              {t(p.headlineKey ?? "proHome.visibleTitle")}
            </h2>
            <p className="mt-1 text-pro-13 text-muted-foreground">
              {t("proHome.visibleCount", { count: p.visibleCount })}
            </p>
            {!gapGroups.length && !hasRequest ? (
              <p className="mt-2 text-pro-16 font-bold text-success">{t("proHome.nothingNow")}</p>
            ) : null}
          </div>
          {gapGroups.length ? (
            <HomeCard>
              <div className="mt-1">
                <VisibilityGroups groups={gapGroups} soft={hasRequest} />
              </div>
            </HomeCard>
          ) : null}
        </>
      )}
      {!p.bookingsError ? (
        <HomeCard label={t("proHome.upcoming")}>
          <h2 className="text-base font-extrabold">{t("proHome.upcoming")}</h2>
          {p.upcoming.length === 0 ? (
            <p className="mt-2 text-pro-13 text-muted-foreground">{t("proHome.noUpcoming")}</p>
          ) : (
            <ul className="m-0 mt-2 list-none p-0">
              {p.upcoming.map((b) => {
                const n = b.customer?.full_name || t("pro.common.customer");
                const s =
                  p.lang === "ar"
                    ? (b.service?.name_ar ?? b.service?.name_en)
                    : (b.service?.name_en ?? b.service?.name_ar);
                const payHint = providerUpcomingBookingSubtitle(
                  b,
                  b.provider_payment,
                  p.paymentDeadlineSettings,
                  p.lang,
                  { paymentsLoaded: b.provider_payments_loaded === true },
                );
                return (
                  <li key={b.id} className="border-t border-border first:border-t-0">
                    <Link
                      to={proPath("/pro/booking/$id") as "/pro/booking/$id"}
                      params={{ id: b.id }}
                      className="focus-ring flex min-h-14 items-center gap-3 py-2"
                    >
                      <ProfileAvatar
                        src={b.customer?.avatar_url}
                        name={n}
                        className="h-10 w-10 shrink-0 rounded-full"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-base font-bold">{n}</span>
                        <span className="block text-pro-13 text-muted-foreground">
                          {s} ·{" "}
                          {formatDate(
                            new Date(b.start_at),
                            { weekday: "short", day: "numeric", month: "short" },
                            p.lang,
                          )}{" "}
                          · {formatTime(new Date(b.start_at), p.lang)}
                          {payHint ? (
                            <>
                              {" · "}
                              <span className="font-bold text-warning-text">
                                {t(payHint.key, payHint.params)}
                              </span>
                            </>
                          ) : null}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {p.monthNet > 0 ? (
            <Link
              to={proPath("/pro/earnings") as "/pro/earnings"}
              className="focus-ring mt-2 flex min-h-12 items-center justify-between gap-3 border-t border-border pt-3"
            >
              <span>
                <span className="block text-pro-13 text-muted-foreground">
                  {t("proHome.monthEarnings")}
                </span>
                <span className="block text-pro-22 font-extrabold">{formatEGP(p.monthNet)}</span>
              </span>
              <span className="text-pro-13 font-bold">{t("proHome.seeEarnings")}</span>
            </Link>
          ) : null}
        </HomeCard>
      ) : null}
      {!visible ? <HelpRow to={proPath("/pro/support")} /> : null}
    </Wrap>
  );
}

function Wrap({
  name,
  avatarUrl,
  children,
}: {
  name: string;
  avatarUrl?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="grid grid-cols-[minmax(0,1fr)] gap-4 bg-surface-2 px-5 pb-8 pt-5"
      data-pro-home
    >
      <ProHomeHello name={name} avatarUrl={avatarUrl} />
      {children}
    </section>
  );
}
