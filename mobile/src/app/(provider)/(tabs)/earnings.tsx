import { View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  earningsHeadlineKind,
  isCommissionSnapshotted,
  providerBookingValue,
  providerEarnedNet,
  type EarningsBucket,
} from "@shared/earnings/aggregateProviderEarnings";
import { useMyProvider, useProviderBookings, useProviderEarnings } from "@/lib/provider/queries";
import { localized, money } from "@/lib/presentation";
import {
  bookingRecordedInWallet,
  providerMoneyBreakdown,
} from "@shared/provider/providerWorkHelpers";
import { ProviderWalletPanel } from "@/components/provider/ProviderWalletPanel";
import { LaunchCommissionBanner } from "@/ui/provider/LaunchCommissionBanner";
import { ProviderPayoutMethods } from "@/components/provider/ProviderPayoutMethods";
import {
  useProviderSettlementBalance,
  useProviderWalletLedger,
} from "@/lib/provider/settlementQueries";
import { Page, moneyTextStyle } from "@/ui/Page";
import { KeyValueRow, LetterAvatar, v5Card } from "@/ui/provider/v5";
import { Text } from "@/ui/Text";
import { colors, radius, sectionGap, space } from "@/ui/theme";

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
          <Text size="sm" tone="muted">
            {t("pro.earnings.yourNet")}
          </Text>
          <Text weight="heavy" size="lg" style={moneyTextStyle(i18n.language)}>
            {money(bucket?.net ?? 0, i18n.language)}
          </Text>
        </View>
      ) : null}
      {kind === "bookingValue" || kind === "mixed" ? (
        <View>
          <Text size="sm" tone="muted">
            {t("proFinalPolish.beforeCommission")}
          </Text>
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
  const completedCount = e.data?.completedCount ?? 0;
  const hasCompleted = completedCount > 0;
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
  // Recent completed bookings; the badge shows only when a ledger entry exists.
  const recentCompleted = completed;
  const hasUnrecordedCommission = !!(
    e.data?.hasUnsnapshottedCaptured ||
    e.data?.hasUnsnapshottedUpcoming ||
    completed.some((booking) => !isCommissionSnapshotted(booking))
  );
  return (
    <Page
      tab
      title={t("pro.earnings.title")}
      queries={[p, e, bookingsQ, balanceQ, walletQ]}
      backgroundColor={colors.surface2}
      contentStyle={{ gap: sectionGap }}
    >
      {e.data?.truncated ? (
        <Text size="sm" tone="muted">
          {t("pro.earnings.truncatedHint")}
        </Text>
      ) : null}
      <LaunchCommissionBanner enabled={!!provider?.id} />
      <ProviderWalletPanel
        providerId={provider?.id}
        showEmpty={!hasCompleted}
        afterBalance={
          <>
            <ProviderPayoutMethods providerId={provider?.id} />
            {hasCompleted ? (
              <View style={v5Card}>
                <Text weight="bold" size="sm" tone="muted">
                  {capturedKind === "bookingValue"
                    ? t("proFinalPolish.beforeCommission")
                    : t("pro.earnings.yourNet")}
                </Text>
                <Text weight="heavy" size="hero" style={moneyTextStyle(i18n.language)}>
                  {money(heroAmount, i18n.language)}
                </Text>
                {capturedKind === "mixed" ? (
                  <Text size="sm" tone="muted">
                    {t("proFinalPolish.beforeCommission")}:{" "}
                    {money(e.data?.captured.bookingValue ?? 0, i18n.language)}
                  </Text>
                ) : null}
                <Text size="sm" tone="muted">
                  {t("pro.earnings.fromCompleted", { count: completedCount })}
                </Text>
                <KeyValueRow label={t("proWork.last7")}>
                  <SplitAmounts
                    bucket={e.data?.last7}
                    hasNet={(e.data?.last7.net ?? 0) > 0}
                    hasBookingValue={(e.data?.last7.bookingValue ?? 0) > 0}
                  />
                </KeyValueRow>
                <KeyValueRow label={t("proWork.thisMonth")} last>
                  <SplitAmounts
                    bucket={e.data?.mtd}
                    hasNet={(e.data?.mtd.net ?? 0) > 0}
                    hasBookingValue={(e.data?.mtd.bookingValue ?? 0) > 0}
                  />
                </KeyValueRow>
              </View>
            ) : null}
            {e.data?.hasSnapshottedUpcoming || e.data?.hasUnsnapshottedUpcoming ? (
              <View style={v5Card}>
                <KeyValueRow label={t("proRound2.upcomingWork")} last>
                  <SplitAmounts
                    bucket={e.data?.upcoming}
                    hasNet={e.data?.hasSnapshottedUpcoming ?? false}
                    hasBookingValue={e.data?.hasUnsnapshottedUpcoming ?? false}
                  />
                </KeyValueRow>
                <Text size="sm" tone="muted">
                  {t("proRound2.upcomingWorkCaption")}
                </Text>
              </View>
            ) : null}
          </>
        }
      />
      {recentCompleted.length ? (
        <View>
          <Text weight="heavy" size="lg" style={{ minHeight: 44 }}>
            {t("pro.earnings.completedBookings")}
          </Text>
          {recentCompleted.map((booking) => {
            const customer = booking.customer as
              | { full_name?: string; avatar_url?: string | null; avatar_style?: string | null }
              | undefined;
            const service = booking.service as { name_ar?: string; name_en?: string } | undefined;
            const snapshotted = isCommissionSnapshotted(booking);
            const breakdown = providerMoneyBreakdown(booking);
            const customerName = customer?.full_name || t("pro.common.customer");
            return (
              <View
                key={String(booking.id)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.md,
                  minHeight: 64,
                  paddingVertical: space.md,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                }}
              >
                <LetterAvatar
                  name={customerName}
                  raw={customer?.avatar_url}
                  avatarStyle={customer?.avatar_style}
                  size={44}
                />
                <View style={{ flex: 1, gap: space.xs }}>
                  <Text weight="bold">{customerName}</Text>
                  <Text tone="muted" size="sm">
                    {localized(service, i18n.language)}
                  </Text>
                  {!snapshotted ? (
                    <Text tone="muted" size="sm">
                      {t("pro.earnings.commissionUnrecorded")}
                    </Text>
                  ) : null}
                  {bookingRecordedInWallet(String(booking.id), walletQ.data) ? (
                    <Text
                      size="sm"
                      weight="bold"
                      tone="success"
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: colors.successTint,
                        borderRadius: radius.pill,
                        paddingHorizontal: space.sm,
                        height: 26,
                        textAlignVertical: "center",
                      }}
                    >
                      {t("pro.earnings.inWallet")}
                    </Text>
                  ) : null}
                  {breakdown ? (
                    <Text tone="muted" size="sm" style={moneyTextStyle(i18n.language)}>
                      {`${t("pro.earnings.breakdownBookingValue")} ${money(breakdown.bookingValue, i18n.language)} − ${t("pro.earnings.breakdownCommission")} ${money(breakdown.commission, i18n.language)}`}
                    </Text>
                  ) : null}
                </View>
                <Text weight="heavy" style={moneyTextStyle(i18n.language)}>
                  {money(
                    snapshotted ? providerEarnedNet(booking) : providerBookingValue(booking),
                    i18n.language,
                  )}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {hasUnrecordedCommission ? (
        <Text tone="muted" size="sm">
          {t("proFinalPolish.summaryCommission")}
        </Text>
      ) : null}
    </Page>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { ProviderErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
