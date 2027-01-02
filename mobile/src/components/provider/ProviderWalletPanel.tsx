import { readFailed } from "@shared/query/readPolicy";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Button } from "@/ui/Button";
import { BrandLogo } from "@/ui/PaymentLogos";
import { useFamyInstapay } from "@/lib/provider/payoutQueries";
import { useTranslation } from "react-i18next";
import { Text } from "@/ui/Text";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { colors, radius, space } from "@/ui/theme";
import { ProviderEmptyState } from "@/ui/ProviderEmptyState";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Wallet } from "lucide-react-native";
import { money, dateTime } from "@/lib/presentation";
import { moneyTextStyle } from "@/ui/Page";
import { v5Card } from "@/ui/provider/v5";
import {
  useProviderCashDebtBlocked,
  useProviderSettlementBalance,
  useProviderSettlementSettings,
  useProviderWalletBookings,
  useProviderWalletLedger,
} from "@/lib/provider/settlementQueries";
import { walletBookingRows, walletState, walletTransferRows } from "@shared/settlement/walletView";

function Signed({ value, language }: { value: number; language: string }) {
  // Sign and amount in separate texts so right-to-left layout never flips them.
  const color = value < 0 ? colors.destructive : colors.success;
  return (
    <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
      <Text weight="heavy" style={{ color }}>
        {value < 0 ? "-" : "+"}
      </Text>
      <Text weight="heavy" style={[{ color }, moneyTextStyle(language)]}>
        {money(Math.abs(value), language)}
      </Text>
    </View>
  );
}

/** Uber-style wallet for providers: balance, how it works, bookings and transfers. */
export function ProviderWalletPanel({
  providerId,
  afterBalance,
  showEmpty = true,
}: {
  providerId: string | undefined;
  /** Rendered between the balance and «الحركات» (the payout method row). */
  afterBalance?: import("react").ReactNode;
  /** Show the «no earnings yet» empty state when the ledger is empty. */
  showEmpty?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const balance = useProviderSettlementBalance(providerId);
  const settings = useProviderSettlementSettings();
  const ledger = useProviderWalletLedger(providerId);
  const bookings = useProviderWalletBookings(ledger.data);
  const blockedQ = useProviderCashDebtBlocked(providerId);
  const [howOpen, setHowOpen] = useState(false);
  const famyInstapay = useFamyInstapay();
  const [copied, setCopied] = useState(false);

  if (!providerId) return null;

  const net = balance.data?.net ?? 0;
  const state = walletState(net);
  const limit = settings.data?.cash_debt_limit ?? 1000;
  const blocked = blockedQ.data === true;
  const bookingRows = walletBookingRows(ledger.data ?? [], bookings.data ?? new Map());
  const transfers = walletTransferRows(ledger.data ?? []);
  const amountColor =
    state === "providerOwes"
      ? colors.destructive
      : state === "famyOwes"
        ? colors.success
        : colors.foreground;

  const row = {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: space.md,
    minHeight: 56,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  } as const;
  // One list «الحركات»: bookings and transfers together, newest first, from the existing ledger.
  const movements = [
    ...bookingRows.map((r) => ({
      key: `b-${r.bookingId}-${r.method}`,
      at: r.at,
      kind: "booking" as const,
      r,
    })),
    ...transfers.map((r) => ({ key: `t-${r.id}`, at: r.at, kind: "transfer" as const, r })),
  ].sort((x, y) => +new Date(String(y.at)) - +new Date(String(x.at)));

  return (
    <View style={{ gap: space.lg }}>
      <View
        style={{
          backgroundColor: colors.plum,
          borderRadius: 20,
          padding: space.lg,
          gap: space.sm,
        }}
      >
        <Text size="sm" style={{ color: colors.onPlumMuted }}>
          {state === "providerOwes" ? t("wallet.pro.providerOwes") : t("wallet.pro.balanceTitle")}
        </Text>
        {balance.isLoading ? (
          <Text tone="inverse">{t("common.loading")}</Text>
        ) : readFailed(balance) ? (
          <Text tone="inverse">{t("wallet.pro.loadError")}</Text>
        ) : (
          <>
            <Text
              size="hero"
              weight="heavy"
              tone="inverse"
              style={state === "even" ? undefined : moneyTextStyle(lang)}
            >
              {state === "even" ? t("wallet.pro.even") : money(Math.abs(net), lang)}
            </Text>
            {state !== "even" ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
                {state === "providerOwes" ? (
                  <ArrowUpRight size={18} color={colors.warningTint} />
                ) : (
                  <ArrowDownLeft size={18} color={colors.successTint} />
                )}
                <Text
                  weight="bold"
                  style={{
                    color: state === "providerOwes" ? colors.warningTint : colors.successTint,
                  }}
                >
                  {t(`wallet.pro.${state}`)}
                </Text>
              </View>
            ) : (
              <CheckCircle2 size={18} color={colors.successTint} />
            )}
            <Text size="sm" style={{ color: colors.onPlumMuted }}>
              {t(`wallet.pro.${state}Hint`)}
            </Text>
          </>
        )}
      </View>
      {blocked ? (
        <ErrorBanner style={{ padding: space.sm }}>
          {t("wallet.pro.blocked", { limit: money(limit, lang) })}
        </ErrorBanner>
      ) : null}
      {state === "providerOwes" && (famyInstapay.data?.handle || famyInstapay.data?.payLink) ? (
        <View style={v5Card}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <BrandLogo brand="instapay" height={12} />
            <Text weight="bold" style={{ flexShrink: 1 }}>
              {t("payout.pro.payInTitle")}
            </Text>
          </View>
          <Text size="sm" tone="muted">
            {t("payout.pro.payInBody")}
          </Text>
          {famyInstapay.data.handle ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("payout.pro.copy")}
              onPress={() =>
                void Clipboard.setStringAsync(famyInstapay.data!.handle).then(() => setCopied(true))
              }
              style={{
                minHeight: 48,
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text weight="bold" style={{ writingDirection: "ltr" }}>
                {famyInstapay.data.handle}
              </Text>
              <Text size="sm" weight="bold" tone="brand">
                {copied ? t("payout.pro.copied") : t("payout.pro.copy")}
              </Text>
            </Pressable>
          ) : null}
          {famyInstapay.data.payLink ? (
            <Button
              label={t("payout.pro.payInOpen")}
              onPress={() => void Linking.openURL(famyInstapay.data!.payLink).catch(() => {})}
            />
          ) : null}
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("wallet.pro.howTitle")}
        onPress={() => setHowOpen((v) => !v)}
        style={{ minHeight: 48, justifyContent: "center" }}
      >
        <Text size="sm" weight="heavy" tone="brand">
          {t("wallet.pro.howTitle")}
        </Text>
      </Pressable>
      {howOpen ? (
        <View style={{ gap: 4 }}>
          {(["how1", "how2", "how3"] as const).map((k) => (
            <Text key={k} size="sm" tone="muted">
              {`• ${t(`wallet.pro.${k}`)}`}
            </Text>
          ))}
        </View>
      ) : null}
      {afterBalance}
      {readFailed(ledger) ? (
        <Text tone="danger" size="sm">
          {t("wallet.pro.loadError")}
        </Text>
      ) : null}
      {ledger.isLoading ? (
        <Text tone="muted" size="sm">
          {t("common.loading")}
        </Text>
      ) : !readFailed(ledger) && movements.length === 0 ? (
        showEmpty ? (
          <ProviderEmptyState
            icon={Wallet}
            title={t("proEarningsEmpty.title")}
            body={t("proEarningsEmpty.body")}
          />
        ) : null
      ) : (
        <View>
          <Text weight="heavy" size="lg" style={{ minHeight: 44 }}>
            {t("wallet.pro.movementsTitle")}
          </Text>
          {movements.map((m) =>
            m.kind === "booking" ? (
              <View key={m.key} style={row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text weight="bold" size="sm">
                    {m.r.method === "fee"
                      ? t("wallet.pro.cancellationFee")
                      : m.r.method === "carried"
                        ? t("wallet.pro.carriedFee")
                        : m.r.price != null
                          ? t(
                              m.r.method === "cash"
                                ? "wallet.pro.paidCash"
                                : "wallet.pro.paidOnline",
                              { amount: money(m.r.price, lang) },
                            )
                          : t(
                              m.r.method === "cash"
                                ? "wallet.pro.cashBooking"
                                : "wallet.pro.onlineBooking",
                            )}
                  </Text>
                  <Text size="sm" tone="muted">
                    {dateTime(m.r.at, lang)}
                  </Text>
                  {m.r.platformDue?.showBreakdown ? (
                    <>
                      {m.r.platformDue.commission != null ? (
                        <Text size="sm" tone="muted">
                          {`${t("wallet.pro.commission")}: ${money(m.r.platformDue.commission, lang)}`}
                        </Text>
                      ) : null}
                      {m.r.platformDue.serviceFee != null ? (
                        <Text size="sm" tone="muted">
                          {`${t("bookFlow.serviceFee")}: ${money(m.r.platformDue.serviceFee, lang)}`}
                        </Text>
                      ) : null}
                      {m.r.platformDue.vat != null ? (
                        <Text size="sm" tone="muted">
                          {`${t("bookFlow.vat")}: ${money(m.r.platformDue.vat, lang)}`}
                        </Text>
                      ) : null}
                      {m.r.platformDue.famySubsidy != null && m.r.platformDue.famySubsidy > 0 ? (
                        <Text size="sm" tone="muted">
                          {`${t("wallet.pro.famyPromoSubsidy")}: ${money(m.r.platformDue.famySubsidy, lang)}`}
                        </Text>
                      ) : null}
                      <Text size="sm" weight="bold">
                        {`${t("wallet.pro.platformDueTotal")}: ${money(m.r.platformDue.total, lang)}`}
                      </Text>
                    </>
                  ) : m.r.platformDue ? (
                    <Text size="sm" weight="bold">
                      {`${t("wallet.pro.platformDueTotal")}: ${money(m.r.platformDue.total, lang)}`}
                    </Text>
                  ) : null}
                  {m.r.providerNet != null ? (
                    <Text size="sm" tone="muted">
                      {`${t(m.r.platformDue ? "wallet.pro.providerNet" : "wallet.pro.netAfterCommission")}: ${money(m.r.providerNet, lang)}`}
                    </Text>
                  ) : null}
                </View>
                <Signed value={m.r.effect} language={lang} />
              </View>
            ) : (
              <View key={m.key} style={row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text weight="bold" size="sm">
                    {t(`wallet.pro.transfer.${m.r.kind}`)}
                  </Text>
                  <Text size="sm" tone="muted">
                    {dateTime(m.r.at, lang)}
                    {m.r.reference ? ` · ${m.r.reference}` : ""}
                  </Text>
                </View>
                <Signed value={m.r.effect} language={lang} />
              </View>
            ),
          )}
        </View>
      )}
    </View>
  );
}
