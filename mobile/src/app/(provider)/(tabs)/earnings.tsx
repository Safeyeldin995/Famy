import { View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  earningsHeadlineKind,
  type EarningsBucket,
} from "@shared/earnings/aggregateProviderEarnings";
import { useMyProvider, useProviderEarnings } from "@/lib/provider/queries";
import { money } from "@/lib/presentation";
import { ProviderWalletPanel } from "@/components/provider/ProviderWalletPanel";
import { LaunchCommissionBanner } from "@/ui/provider/LaunchCommissionBanner";
import { ProviderPayoutMethods } from "@/components/provider/ProviderPayoutMethods";
import {
  useProviderSettlementBalance,
  useProviderWalletLedger,
} from "@/lib/provider/settlementQueries";
import { Page, moneyTextStyle } from "@/ui/Page";
import { KeyValueRow, v5Card } from "@/ui/provider/v5";
import { Text } from "@/ui/Text";
import { colors, sectionGap, space } from "@/ui/theme";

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
  const balanceQ = useProviderSettlementBalance(provider?.id);
  const walletQ = useProviderWalletLedger(provider?.id);
  const hasCompleted = (e.data?.completedCount ?? 0) > 0;
  return (
    <Page
      tab
      title={t("pro.earnings.title")}
      queries={[p, e, balanceQ, walletQ]}
      backgroundColor={colors.surface2}
      contentStyle={{ gap: sectionGap }}
    >
      <LaunchCommissionBanner enabled={!!provider?.id} />
      <ProviderWalletPanel
        providerId={provider?.id}
        afterBalance={
          <>
            <ProviderPayoutMethods providerId={provider?.id} />
            {hasCompleted ? (
              <View style={v5Card}>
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
          </>
        }
      />
    </Page>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { ProviderErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
