import { readFailed } from "@/lib/query/readPolicy";
import { ProviderRequestCard } from "@/components/provider/ProviderRequestCard";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { formatDate, formatTime } from "@/lib/format";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ProviderShell } from "@/components/famio/ProviderShell";
import { PageHeader } from "@/components/famio/PageHeader";
import { SegmentedControl, EmptyState, StatusPill } from "@/components/famio/ui";
import { QueryError } from "@/components/famio/QueryError";
import { useLang } from "@/components/famio/LanguageToggle";
import { useMyProvider, useProviderBookings } from "@/lib/db/provider-queries";
import { formatEGP, BOOKING_ACTIVE_STATUSES } from "@/lib/utils";
import {
  defaultProviderJobsTab,
  groupProviderUpcomingBookings,
  providerUpcomingDayLabel,
} from "@/lib/provider/providerJobsList";
import {
  providerHomeActiveBookingNextStepKey,
  providerHomeActiveBookingStatusKey,
} from "@/lib/home/activeHomeBookings";
import { Loader2 } from "lucide-react";
import { proPath } from "@/lib/provider/proPath";
import { providerBookingValue } from "@/lib/earnings/aggregateProviderEarnings";
import { v5Card } from "@/lib/web/v5Classes";

export const Route = createFileRoute("/pro/bookings")({ component: ProBookings });

type Tab = "requests" | "upcoming" | "history";

function statusTone(status: string): "brand" | "success" | "warning" | "muted" {
  if (status === "pending") return "warning";
  if (status === "completed") return "success";
  if (status === "cancelled" || status === "no_show") return "muted";
  return "brand";
}

function BookingsTable({
  list,
  lang,
  dateLoc,
  proPath,
  t,
}: {
  list: any[];
  lang: string;
  dateLoc: string;
  proPath: (path: string) => string;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  return (
    <table className="pro-bookings-table w-full text-start">
      <thead>
        <tr>
          <th scope="col">{t("pro.bookings.colDate")}</th>
          <th scope="col">{t("pro.bookings.colCustomer")}</th>
          <th scope="col">{t("pro.bookings.colService")}</th>
          <th scope="col">{t("pro.bookings.colStatus")}</th>
          <th scope="col">{t("pro.earnings.bookingValue")}</th>
        </tr>
      </thead>
      <tbody>
        {list.map((b) => {
          const start = new Date(b.start_at);
          const status = String(b.status ?? "");
          const serviceName =
            lang === "ar"
              ? (b.service?.name_ar ?? b.service?.name_en)
              : (b.service?.name_en ?? b.service?.name_ar);
          return (
            <tr key={b.id}>
              <td>
                <Link
                  to={proPath("/pro/booking/$id") as "/pro/booking/$id"}
                  params={{ id: b.id }}
                  className="focus-ring font-bold"
                >
                  {formatDate(start, { weekday: "short", day: "numeric", month: "short" }, dateLoc)}{" "}
                  · {formatTime(start, dateLoc)}
                </Link>
              </td>
              <td>{b.customer?.full_name || t("pro.common.customer")}</td>
              <td>{serviceName}</td>
              <td>
                <StatusPill tone={statusTone(status)}>
                  {String(t(`pro.statuses.${status}`, { defaultValue: status }))}
                </StatusPill>
              </td>
              <td className="whitespace-nowrap font-extrabold">
                {formatEGP(providerBookingValue(b))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function UpcomingBookingCard({
  booking,
  lang,
  dateLoc,
  emphasize,
  proPath,
  t,
}: {
  booking: any;
  lang: string;
  dateLoc: string;
  emphasize: boolean;
  proPath: (path: string) => string;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const start = new Date(booking.start_at);
  const end = new Date(booking.end_at);
  const name = booking.customer?.full_name || t("pro.common.customer");
  const serviceName =
    lang === "ar"
      ? (booking.service?.name_ar ?? booking.service?.name_en)
      : (booking.service?.name_en ?? booking.service?.name_ar);
  const status = String(booking.status ?? "");
  const statusKey = providerHomeActiveBookingStatusKey(status);
  const nextStepKey = providerHomeActiveBookingNextStepKey(status);

  return (
    <Link
      to={proPath("/pro/booking/$id") as "/pro/booking/$id"}
      params={{ id: booking.id }}
      className={`focus-ring tap-scale block p-4 ${v5Card}`}
    >
      <div className="flex items-center gap-3">
        <ProfileAvatar
          src={booking.customer?.avatar_url}
          avatarStyle={booking.customer?.avatar_style}
          name={name}
          className="h-11 w-11 rounded-full"
        />
        <div className="min-w-0 flex-1 break-words text-pro-16 font-extrabold">{name}</div>
        <div className="shrink-0 text-end">
          <div className="whitespace-nowrap text-pro-16 font-extrabold text-brand-text">
            {formatEGP(providerBookingValue(booking))}
          </div>
          <div className="text-pro-12 font-medium text-muted-foreground">
            {t("pro.earnings.bookingValue")}
          </div>
        </div>
      </div>
      {emphasize && (statusKey || nextStepKey) ? (
        <div className="mt-2 flex flex-col items-start gap-2">
          {statusKey ? (
            <StatusPill tone={statusTone(status)}>{t(statusKey)}</StatusPill>
          ) : (
            <StatusPill tone={statusTone(status)}>
              {String(t(`pro.statuses.${status}`, { defaultValue: status }))}
            </StatusPill>
          )}
          {nextStepKey ? (
            <p className="text-pro-13 font-extrabold text-brand-text">{t(nextStepKey)}</p>
          ) : null}
        </div>
      ) : null}
      <p className="mt-2 text-pro-13 leading-relaxed text-muted-foreground">
        {serviceName} ·{" "}
        {formatDate(start, { weekday: "short", day: "numeric", month: "short" }, dateLoc)} ·{" "}
        {formatTime(start, dateLoc)} ·{" "}
        {formatBookingDurationLabel(booking.start_at, booking.end_at, lang, t)}
      </p>
      {!emphasize ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusPill tone={statusTone(status)}>
            {String(t(`pro.statuses.${status}`, { defaultValue: status }))}
          </StatusPill>
        </div>
      ) : null}
    </Link>
  );
}

function ProBookings() {
  const { t } = useTranslation();
  const lang = useLang();
  const dateLoc = lang === "ar" ? "ar-EG" : "en-US";
  const p = useMyProvider();
  const provider = p.data as any;
  const q = useProviderBookings(provider?.id);
  const [tab, setTab] = useState<Tab>("upcoming");
  const [tabPinned, setTabPinned] = useState(false);

  const lists = useMemo(() => {
    const all = q.data ?? [];
    return {
      requests: all.filter((b: any) => b.status === "pending"),
      upcoming: all
        .filter((b: any) => BOOKING_ACTIVE_STATUSES.includes(b.status))
        .sort((a: any, b: any) => +new Date(a.start_at) - +new Date(b.start_at)),
      history: all.filter((b: any) =>
        ["completed", "cancelled", "no_show", "disputed"].includes(b.status),
      ),
    };
  }, [q.data]);

  useEffect(() => {
    if (tabPinned || !q.data) return;
    setTab(defaultProviderJobsTab(lists.requests.length, lists.upcoming));
  }, [q.data, lists.requests.length, lists.upcoming, tabPinned]);

  const upcomingSections = useMemo(
    () => groupProviderUpcomingBookings(lists.upcoming),
    [lists.upcoming],
  );

  if (p.isLoading) {
    return (
      <ProviderShell>
        <div className="px-5 py-20">
          <Loader2 className="h-8 w-8 animate-spin text-brand-text" />
        </div>
      </ProviderShell>
    );
  }

  if (readFailed(p)) {
    return (
      <ProviderShell>
        <QueryError onRetry={() => p.refetch()} />
      </ProviderShell>
    );
  }

  const list = lists[tab];
  const tabLabel = t(`pro.bookings.${tab}`);
  const emptyBody =
    tab === "requests"
      ? t("pro.bookings.emptyRequests")
      : tab === "upcoming"
        ? t("pro.bookings.emptyUpcoming")
        : t("pro.bookings.emptyHistory");

  return (
    <ProviderShell>
      <PageHeader title={t("pro.bookings.title")} />
      <div className="px-5 pb-4 pt-2">
        <SegmentedControl
          value={tab}
          onChange={(value) => {
            setTabPinned(true);
            setTab(value);
          }}
          options={[
            { value: "upcoming", label: t("pro.bookings.upcoming") },
            {
              value: "requests",
              label: t("pro.bookings.requests"),
              badgeCount: lists.requests.length > 0 ? lists.requests.length : undefined,
            },
            { value: "history", label: t("pro.bookings.history") },
          ]}
        />
      </div>

      {!q.isLoading && !readFailed(q) && tab !== "requests" && list.length > 0 ? (
        <div className="pro-bookings-table-wrap hidden px-8 pb-10 lg:block">
          <div
            className="overflow-x-auto"
            role="region"
            aria-label={t("pro.bookings.title")}
            tabIndex={0}
          >
            <BookingsTable list={list} lang={lang} dateLoc={dateLoc} proPath={proPath} t={t} />
          </div>
        </div>
      ) : null}
      <div
        className={`space-y-4 px-5 pb-28 ${tab !== "requests" && list.length > 0 ? "lg:hidden" : ""}`}
      >
        {q.isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-[2rem] bg-surface-2" />
          ))
        ) : readFailed(q) ? (
          <QueryError onRetry={() => q.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={tab === "requests" ? "inbox" : "calendar"}
            title={t("pro.bookings.empty", { tab: tabLabel })}
            body={emptyBody}
          />
        ) : tab === "upcoming" ? (
          upcomingSections.map((section, index) => (
            <JobsSection
              key={`${section.kind}-${section.kind === "day" ? section.dayKey : section.kind}`}
            >
              {section.kind === "now" ? (
                <p className="text-pro-13 font-black uppercase tracking-wider text-foreground">
                  {t("pro.bookings.sectionNow")}
                </p>
              ) : null}
              {section.kind === "today" ? (
                <p className="text-pro-13 font-black uppercase tracking-wider text-foreground">
                  {t("pro.bookings.sectionToday")}
                </p>
              ) : null}
              {section.kind === "day" &&
              !upcomingSections.slice(0, index).some((s) => s.kind === "day") ? (
                <p className="text-pro-13 font-black uppercase tracking-wider text-foreground">
                  {t("pro.bookings.sectionLater")}
                </p>
              ) : null}
              {section.kind === "day" ? (
                <p className="text-pro-12 font-bold text-muted-foreground">
                  {providerUpcomingDayLabel(section.dayKey, lang)}
                </p>
              ) : null}
              {section.bookings.map((b: any) => (
                <UpcomingBookingCard
                  key={b.id}
                  booking={b}
                  lang={lang}
                  dateLoc={dateLoc}
                  emphasize={section.kind === "now"}
                  proPath={proPath}
                  t={t}
                />
              ))}
            </JobsSection>
          ))
        ) : (
          list.map((b: any) => {
            if (tab === "requests") return <ProviderRequestCard key={b.id} booking={b} />;
            return (
              <UpcomingBookingCard
                key={b.id}
                booking={b}
                lang={lang}
                dateLoc={dateLoc}
                emphasize={false}
                proPath={proPath}
                t={t}
              />
            );
          })
        )}
      </div>
    </ProviderShell>
  );
}

function JobsSection({ children }: { children: ReactNode }) {
  return <div className="space-y-4">{children}</div>;
}
