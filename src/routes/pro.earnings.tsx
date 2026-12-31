import { readFailed } from "@/lib/query/readPolicy";
import { WorkMoney } from "@/components/provider/WorkMoney";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { formatDate } from "@/lib/format";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ProviderShell } from "@/components/famio/ProviderShell";
import { QueryError } from "@/components/famio/QueryError";
import { PageHeader } from "@/components/famio/PageHeader";
import { Card } from "@/components/famio/ui";
import { useLang } from "@/components/famio/LanguageToggle";
import { useMyProvider, useProviderBookings, useProviderEarnings } from "@/lib/db/provider-queries";
import {
  earningsHeadlineKind,
  type EarningsBucket,
} from "@/lib/earnings/aggregateProviderEarnings";
import {
  earningsRowAmount,
  earningsRowLabelKeyForBooking,
  earningsRowIsUnsnapshottedCompleted,
} from "@/lib/earnings/providerEarningsSlice";
import type { ProviderEarningsSlice } from "@/lib/earnings/providerEarningsSlice";
import { formatEGP } from "@/lib/utils";
import { ProviderWalletPanel } from "@/components/provider/ProviderWalletPanel";
import { LaunchCommissionBanner } from "@/components/provider/LaunchCommissionBanner";
import { ProviderPayoutMethodsPanel } from "@/components/provider/ProviderPayoutMethodsPanel";

export const Route = createFileRoute("/pro/earnings")({ component: EarningsPage });

function SplitAmounts({
  bucket,
  hasNet,
  hasBookingValue,
}: {
  bucket: EarningsBucket | undefined;
  hasNet: boolean;
  hasBookingValue: boolean;
}) {
  const { t } = useTranslation();
  const kind = earningsHeadlineKind(hasNet, hasBookingValue);
  const net = bucket?.net ?? 0;
  const bookingValue = bucket?.bookingValue ?? 0;
  return (
    <div className="mt-2 space-y-2">
      {kind !== "bookingValue" && (
        <div>
          <div className="text-pro-12 text-muted-foreground">{t("pro.earnings.yourNet")}</div>
          <WorkMoney amount={net} />
        </div>
      )}
      {(kind === "bookingValue" || kind === "mixed") && (
        <div>
          {kind === "mixed" && (
            <div className="text-pro-12 text-muted-foreground">
              {t("proFinalPolish.beforeCommission")}
            </div>
          )}
          <WorkMoney amount={bookingValue} />
        </div>
      )}
    </div>
  );
}

function EarningsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const dateLoc = lang === "ar" ? "ar-EG" : "en-US";
  const p = useMyProvider();
  const provider = p.data as any;
  const e = useProviderEarnings(provider?.id);
  const bookingsQ = useProviderBookings(provider?.id);
  const bookingById = new Map(
    ((bookingsQ.data ?? []) as { id: string }[]).map((b) => [b.id, b] as const),
  );
  type RecentRow = {
    id: string;
    start_at: string;
    status?: string;
    price_provider_net?: number | null;
    price_subtotal?: number | null;
    price_extras_total?: number | null;
    price_travel_fee?: number | null;
    earnings?: ProviderEarningsSlice | null;
  };

  const recentFromEarnings = (e.data?.bookings ?? []).filter(
    (b) =>
      b.earnings &&
      b.earnings.slice !== "excluded" &&
      b.earnings.slice !== "upcoming" &&
      b.earnings.amount > 0.005,
  );

  const recentUnsnapshotted = ((bookingsQ.data ?? []) as RecentRow[]).filter(
    (b) =>
      earningsRowIsUnsnapshottedCompleted(b) &&
      !recentFromEarnings.some((r) => r.id === b.id),
  );

  const recentEarnings = [...recentFromEarnings, ...recentUnsnapshotted]
    .filter((b): b is RecentRow & { id: string } => Boolean(b.id))
    .sort((a, b) => new Date(b.start_at).getTime() - new Date(a.start_at).getTime())
    .slice(0, 20);

  const capturedKind = earningsHeadlineKind(
    e.data?.hasSnapshottedCaptured ?? false,
    e.data?.hasUnsnapshottedCaptured ?? false,
  );

  const heroAmount =
    capturedKind === "bookingValue"
      ? (e.data?.captured.bookingValue ?? 0)
      : (e.data?.captured.net ?? 0);

  const hasUnrecordedCommission =
    e.data?.hasUnsnapshottedCaptured || e.data?.hasUnsnapshottedUpcoming;

  if (readFailed(p) || readFailed(e) || readFailed(bookingsQ)) {
    return (
      <ProviderShell>
        <PageHeader title={t("pro.earnings.title")} />
        <div className="px-5 pb-6 pt-2">
          <QueryError
            title={readFailed(e) ? t("pro.earnings.loadError") : undefined}
            onRetry={() => {
              void p.refetch();
              void e.refetch();
              void bookingsQ.refetch();
            }}
          />
        </div>
      </ProviderShell>
    );
  }

  if (p.isLoading || e.isLoading || bookingsQ.isLoading) {
    return (
      <ProviderShell>
        <PageHeader title={t("pro.earnings.title")} />
        <div className="space-y-3 px-5 pb-6 pt-2" role="status">
          <div className="h-24 animate-pulse rounded-3xl bg-surface" />
          <div className="h-32 animate-pulse rounded-3xl bg-surface" />
        </div>
      </ProviderShell>
    );
  }

  return (
    <ProviderShell>
      <PageHeader title={t("pro.earnings.title")} />
      <div className="pro-cols space-y-3 px-5 pb-6 pt-2">
        {e.data?.truncated ? (
          <p className="text-pro-12 text-muted-foreground">{t("pro.earnings.truncatedHint")}</p>
        ) : null}
        <LaunchCommissionBanner enabled={!!provider?.id} />
        <ProviderWalletPanel providerId={provider?.id} audience="pro" />
        <ProviderPayoutMethodsPanel providerId={provider?.id} audience="pro" />
        <Card className="min-w-0 border-brand/20 bg-brand/5 p-4">
          <h2 className="text-pro-13 font-extrabold">{t("proWork.last7")}</h2>
          <SplitAmounts
            bucket={e.data?.last7}
            hasNet={(e.data?.last7.net ?? 0) > 0}
            hasBookingValue={(e.data?.last7.bookingValue ?? 0) > 0}
          />
        </Card>
        {hasUnrecordedCommission && (
          <p className="text-pro-12 text-muted-foreground">{t("pro.earnings.bookingValue")}</p>
        )}
        <section className="rounded-2xl bg-brand p-5 text-brand-foreground">
          <h2 className="mb-2 text-pro-18 font-extrabold">{t("proRound2.paid")}</h2>
          {capturedKind !== "bookingValue" && (
            <p className="text-pro-14 font-bold">{t("pro.earnings.yourNet")}</p>
          )}
          <p className="mt-2 whitespace-nowrap text-pro-32 font-extrabold">
            {formatEGP(heroAmount)}
          </p>
          {capturedKind === "mixed" && (
            <p className="mt-2 text-pro-13">
              {t("proFinalPolish.beforeCommission")}:{" "}
              <span className="whitespace-nowrap font-bold">
                {formatEGP(e.data?.captured.bookingValue ?? 0)}
              </span>
            </p>
          )}
          <p className="mt-2 text-pro-12">
            {t("pro.earnings.fromCompleted", { count: e.data?.completedCount ?? 0 })}
          </p>
        </section>
        <Card className="min-w-0 p-3">
          <h2 className="text-pro-13 font-bold">{t("proWork.thisMonth")}</h2>
          <SplitAmounts
            bucket={e.data?.mtd}
            hasNet={(e.data?.mtd.net ?? 0) > 0}
            hasBookingValue={(e.data?.mtd.bookingValue ?? 0) > 0}
          />
        </Card>
        <Card className="p-3">
          <h2 className="text-pro-13 font-bold">{t("proRound2.upcomingWork")}</h2>
          <SplitAmounts
            bucket={e.data?.upcoming}
            hasNet={e.data?.hasSnapshottedUpcoming ?? false}
            hasBookingValue={e.data?.hasUnsnapshottedUpcoming ?? false}
          />
          <p className="mt-1 text-pro-12 text-muted-foreground">
            {t("proRound2.upcomingWorkCaption")}
          </p>
        </Card>
        {hasUnrecordedCommission && (
          <p className="text-pro-12 text-muted-foreground">
            {t("proFinalPolish.summaryCommission")}
          </p>
        )}
        <section>
          <h2 className="mb-2 text-pro-14 font-extrabold">{t("pro.earnings.recentPayouts")}</h2>
          {recentEarnings.length === 0 ? (
            <p className="py-6 text-center text-pro-14 text-muted-foreground">
              {t("pro.earnings.noPayoutsBody")}
            </p>
          ) : (
            <div className="divide-y divide-border/50 rounded-2xl bg-surface px-3">
              {recentEarnings.map((b) => {
                const detail = bookingById.get(b.id!) as
                  | {
                      customer?: { full_name?: string; avatar_url?: string; avatar_style?: string };
                      service?: { name_ar?: string; name_en?: string };
                    }
                  | undefined;
                const name = detail?.customer?.full_name || t("pro.common.customer");
                const sname =
                  lang === "ar"
                    ? (detail?.service?.name_ar ?? detail?.service?.name_en)
                    : (detail?.service?.name_en ?? detail?.service?.name_ar);
                const amount = earningsRowAmount(b);
                const labelKey = earningsRowLabelKeyForBooking(b);
                const unrecordedNote = labelKey === "pro.earnings.commissionUnrecorded";
                return (
                  <div key={b.id} className="flex items-center gap-3 py-3">
                    <ProfileAvatar
                      src={detail?.customer?.avatar_url}
                      avatarStyle={detail?.customer?.avatar_style}
                      name={name}
                      className="h-11 w-11 rounded-full"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-pro-14 font-bold">{name}</p>
                      <p className="mt-1 text-pro-12 text-muted-foreground">
                        {sname} ·{" "}
                        {formatDate(
                          new Date(b.start_at),
                          { day: "numeric", month: "short" },
                          dateLoc,
                        )}
                      </p>
                      {unrecordedNote ? (
                        <p className="mt-1 text-pro-12 text-muted-foreground">{t(labelKey)}</p>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-end">
                      <p className="whitespace-nowrap text-pro-14 font-extrabold">
                        {formatEGP(amount)}
                      </p>
                      {labelKey && !unrecordedNote ? (
                        <p className="text-pro-12 text-muted-foreground">{t(labelKey)}</p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </ProviderShell>
  );
}
