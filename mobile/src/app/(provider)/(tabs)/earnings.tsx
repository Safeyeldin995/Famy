import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/ui/ProviderCard";
import {
  earningsHeadlineKind,
  isCommissionSnapshotted,
  providerBookingValue,
  type EarningsBucket,
} from "@shared/earnings/aggregateProviderEarnings";
import { useMyProvider, useProviderBookings, useProviderEarnings } from "@/lib/provider/queries";
import { localized, money } from "@/lib/presentation";
import { ProviderWalletPanel } from "@/components/provider/ProviderWalletPanel";
import { LaunchCommissionBanner } from "@/ui/provider/LaunchCommissionBanner";
import { ProviderPayoutMethods } from "@/components/provider/ProviderPayoutMethods";
import {
  useProviderSettlementBalance,
  useProviderWalletLedger,
} from "@/lib/provider/settlementQueries";
import { Page, QueryState, moneyTextStyle } from "@/ui/Page";
import {
  bookingRecordedInWallet,
  providerMoneyBreakdown,
} from "@shared/provider/providerWorkHelpers";
import { Text } from "@/ui/Text";
import { colors, radius, sectionGap, shadow, space } from "@/ui/theme";

function SplitAmounts({
  bucket,
  hasNet,
  hasBookingValue,
}: {
  bucket?: EarningsBucket;
  hasNet: boolean;
  hasBookingValue: boolean;
}) {
  const { t, i18n } = useTranslation();
  const kind = earningsHeadlineKind(hasNet, hasBookingValue);
  return (
    <View style={{ gap: space.sm }}>
      {kind !== "bookingValue" ? (
        <View>
          <Text size="xs" tone="muted">
            {t("pro.earnings.yourNet")}
          </Text>
          <Text weight="heavy" size="lg" style={moneyTextStyle(i18n.language)}>
            {money(bucket?.net ?? 0, i18n.language)}
          </Text>
        </View>
      ) : null}
      {kind === "bookingValue" || kind === "mixed" ? (
        <View>
          {kind === "mixed" ? (
            <Text size="xs" tone="muted">
              {t("proFinalPolish.beforeCommission")}
            </Text>
          ) : null}
          <Text weight="heavy" size="lg" style={moneyTextStyle(i18n.language)}>
            {money(bucket?.bookingValue ?? 0, i18n.language)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export default function ProviderEarnings() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as { id?: string } | null | undefined;
  const e = useProviderEarnings(provider?.id);
  const bookingsQ = useProviderBookings(provider?.id);
  const balanceQ = useProviderSettlementBalance(provider?.id);
  const walletQ = useProviderWalletLedger(provider?.id);
  const capturedKind = earningsHeadlineKind(
    e.data?.hasSnapshottedCaptured ?? false,
    e.data?.hasUnsnapshottedCaptured ?? false,
  );
  const heroAmount =
    capturedKind === "bookingValue"
      ? (e.data?.captured.bookingValue ?? 0)
      : (e.data?.captured.net ?? 0);
  const completed = ((bookingsQ.data ?? []) as Record<string, unknown>[])
    .filter((booking) => booking.status === "completed")
    .sort((a, b) => +new Date(String(b.start_at)) - +new Date(String(a.start_at)))
    .slice(0, 20);
  const hasUnrecordedCommission = !!(
    e.data?.hasUnsnapshottedCaptured ||
    e.data?.hasUnsnapshottedUpcoming ||
    completed.some((booking) => !isCommissionSnapshotted(booking))
  );
  const card = {
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    padding: space.md,
    gap: space.sm,
    ...shadow.card,
  } as const;
  return (
    <Page
      tab
      title={t("pro.earnings.title")}
      queries={[p, e, bookingsQ, balanceQ, walletQ]}
      contentStyle={{ gap: sectionGap }}
    >
      <LaunchCommissionBanner enabled={!!provider?.id} />
      <ProviderWalletPanel providerId={provider?.id} />
      <ProviderPayoutMethods providerId={provider?.id} />
      <QueryState query={e} skeleton="detail">
        {(e.data?.completedCount ?? 0) === 0 ? (
          <View style={{ ...card, alignItems: "center", paddingVertical: space.xl }}>
            <Text weight="heavy">{t("proEarningsEmpty.title")}</Text>
            <Text tone="muted" size="sm" style={{ textAlign: "center" }}>
              {t("proEarningsEmpty.body")}
            </Text>
          </View>
        ) : (
          <View style={card}>
            {capturedKind !== "bookingValue" ? (
              <Text weight="bold" size="sm" tone="muted">
                {t("pro.earnings.yourNet")}
              </Text>
            ) : (
              <Text weight="bold" size="sm" tone="muted">
                {t("pro.earnings.bookingValue")}
              </Text>
            )}
            <Text weight="heavy" size="hero" style={moneyTextStyle(i18n.language)}>
              {money(heroAmount, i18n.language)}
            </Text>
            {capturedKind === "mixed" ? (
              <Text size="sm" tone="muted">
                {t("proFinalPolish.beforeCommission")}:{" "}
                {money(e.data?.captured.bookingValue ?? 0, i18n.language)}
              </Text>
            ) : null}
            <Text size="xs" tone="muted">
              {t("pro.earnings.fromCompleted", { count: e.data?.completedCount ?? 0 })}
            </Text>
            <View
              style={{
                flexDirection: "row",
                gap: space.md,
                borderTopWidth: 1,
                borderTopColor: colors.border,
                paddingTop: space.md,
              }}
            >
              <View style={{ flex: 1, gap: space.xs }}>
                <Text weight="bold" size="sm" tone="muted">
                  {t("proWork.last7")}
                </Text>
                <SplitAmounts
                  bucket={e.data?.last7}
                  hasNet={(e.data?.last7.net ?? 0) > 0}
                  hasBookingValue={(e.data?.last7.bookingValue ?? 0) > 0}
                />
              </View>
              <View style={{ flex: 1, gap: space.xs }}>
                <Text weight="bold" size="sm" tone="muted">
                  {t("proWork.thisMonth")}
                </Text>
                <SplitAmounts
                  bucket={e.data?.mtd}
                  hasNet={(e.data?.mtd.net ?? 0) > 0}
                  hasBookingValue={(e.data?.mtd.bookingValue ?? 0) > 0}
                />
              </View>
            </View>
          </View>
        )}
        <View style={card}>
          <Text weight="bold" size="sm">
            {t("proRound2.upcomingWork")}
          </Text>
          <SplitAmounts
            bucket={e.data?.upcoming}
            hasNet={e.data?.hasSnapshottedUpcoming ?? false}
            hasBookingValue={e.data?.hasUnsnapshottedUpcoming ?? false}
          />
          <Text tone="muted" size="xs">
            {t("proRound2.upcomingWorkCaption")}
          </Text>
        </View>
      </QueryState>
      {hasUnrecordedCommission ? (
        <Text tone="muted" size="xs">
          {t("proFinalPolish.summaryCommission")}
        </Text>
      ) : null}
      <Text weight="heavy">{t("pro.earnings.recentPayouts")}</Text>
      <Text tone="muted" size="xs">
        {t("pro.earnings.recentWorkHint")}
      </Text>
      <QueryState query={bookingsQ} empty={!completed.length} emptyKey="pro.earnings.noPayoutsBody">
        {completed.map((booking) => {
          const customer = booking.customer as
            | { full_name?: string; avatar_url?: string | null; avatar_style?: string | null }
            | undefined;
          const service = booking.service as { name_ar?: string; name_en?: string } | undefined;
          const snapshotted = isCommissionSnapshotted(booking);
          const breakdown = providerMoneyBreakdown(booking);
          const inWallet = bookingRecordedInWallet(String(booking.id), walletQ.data);
          return (
            <View
              key={String(booking.id)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space.md,
                backgroundColor: colors.surface,
                borderRadius: radius.card,
                padding: space.md,
                ...shadow.card,
              }}
            >
              <Avatar
                round
                raw={customer?.avatar_url}
                name={customer?.full_name || t("pro.common.customer")}
                avatarStyle={customer?.avatar_style}
                size={44}
              />
              <View style={{ flex: 1, gap: space.xs }}>
                <Text weight="bold">{customer?.full_name || t("pro.common.customer")}</Text>
                <Text tone="muted" size="xs">
                  {localized(service, i18n.language)}
                </Text>
                {!snapshotted ? (
                  <Text tone="muted" size="xs">
                    {t("pro.earnings.commissionUnrecorded")}
                  </Text>
                ) : null}
                {breakdown ? (
                  <Text tone="muted" size="xs" style={moneyTextStyle(i18n.language)}>
                    {`${t("pro.earnings.breakdownBookingValue")} ${money(breakdown.bookingValue, i18n.language)} − ${t("pro.earnings.breakdownCommission")} ${money(breakdown.commission, i18n.language)}`}
                  </Text>
                ) : null}
                {inWallet ? (
                  <Text
                    size="xs"
                    weight="bold"
                    tone="success"
                    style={{
                      alignSelf: "flex-start",
                      backgroundColor: colors.successTint,
                      borderRadius: radius.pill,
                      paddingHorizontal: space.sm,
                      paddingVertical: 2,
                    }}
                  >
                    {t("pro.earnings.inWallet")}
                  </Text>
                ) : null}
              </View>
              <Text weight="heavy" style={moneyTextStyle(i18n.language)}>
                {money(
                  snapshotted
                    ? Number(booking.price_provider_net ?? 0)
                    : providerBookingValue(booking),
                  i18n.language,
                )}
              </Text>
            </View>
          );
        })}
      </QueryState>
    </Page>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { ProviderErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
