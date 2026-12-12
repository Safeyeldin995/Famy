import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { TFunction } from "i18next";
import { Banknote, Check, Wallet } from "lucide-react-native";
import { colors, radius, selectionControl, shadow, space } from "@/ui/theme";
import { Text } from "@/ui/Text";
import { money } from "@/lib/presentation";
import { ApplePayMark, GooglePayMark, PaymentLogos, BrandLogo } from "@/ui/PaymentLogos";

export type CheckoutPaymentRow = {
  id: string;
  title: string;
  subtitle?: string;
  leading: ReactNode;
  selectable?: boolean;
  /** Shown at the end of a non-selectable row instead of a radio (for example "Applied"). */
  appliedLabel?: string;
  testID?: string;
};

function PaymentRadio({ selected }: { selected: boolean }) {
  return (
    <View
      style={[
        styles.radio,
        selected
          ? { borderColor: colors.brand, borderWidth: 7 }
          : { borderColor: colors.selectionRadioOff, borderWidth: 2 },
      ]}
    />
  );
}

export function CheckoutPaymentMethodCard({
  value,
  onChange,
  rows,
}: {
  value: string;
  onChange: (id: string) => void;
  rows: CheckoutPaymentRow[];
}) {
  return (
    <View style={styles.card}>
      {rows.map((row, index) => {
        const selected = value === row.id;
        const selectable = row.selectable !== false;
        const inner = (
          <>
            {row.leading}
            <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
              <Text size="body" weight={selected ? "bold" : "regular"}>
                {row.title}
              </Text>
              {row.subtitle ? (
                <Text size="caption" tone="muted">
                  {row.subtitle}
                </Text>
              ) : null}
            </View>
            {selectable ? (
              <PaymentRadio selected={selected} />
            ) : row.appliedLabel ? (
              <View style={styles.appliedBadge}>
                <Check size={14} color={colors.success} />
                <Text size="caption" weight="bold" tone="success">
                  {row.appliedLabel}
                </Text>
              </View>
            ) : null}
          </>
        );
        return (
          <View key={row.id}>
            {selectable ? (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={row.title}
                testID={row.testID}
                onPress={() => onChange(row.id)}
                style={[
                  styles.row,
                  selected && {
                    marginHorizontal: -space.sm,
                    paddingHorizontal: space.sm,
                    borderRadius: radius.lg,
                    ...selectionControl.selected,
                  },
                ]}
              >
                {inner}
              </Pressable>
            ) : (
              <View style={styles.row} testID={row.testID}>
                {inner}
              </View>
            )}
            {index < rows.length - 1 ? <View style={styles.divider} /> : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * What the wallet does for the payment method that is selected right now:
 * `applied` carries the amount the checkout split takes from the balance.
 */
export type CheckoutWalletRowState = { kind: "applied"; amount: number } | { kind: "notUsed" };

/** Wallet info row for review & pay (balance is applied server-side at checkout). */
export function buildCheckoutWalletPaymentRow(
  lang: string,
  available: number,
  t: TFunction,
  state: CheckoutWalletRowState | "available",
  notUsedReason?: "instapay",
): CheckoutPaymentRow | null {
  if (available <= 0.005) return null;
  let subtitle = t("payment.walletCheckoutAvailable", { amount: money(available, lang) });
  let appliedLabel: string | undefined;
  if (state !== "available") {
    if (state.kind === "applied") {
      subtitle = t("payment.walletCheckoutApplied", { amount: money(state.amount, lang) });
      appliedLabel = t("payment.walletAppliedBadge");
    } else if (notUsedReason === "instapay") {
      subtitle = t("payment.walletCheckoutNotWithInstapay");
    }
  }
  return {
    id: "__wallet_info__",
    selectable: false,
    testID: "pay-wallet",
    title: t("payment.payWithWallet"),
    subtitle,
    appliedLabel,
    leading: (
      <View style={styles.leadingTint}>
        <Wallet size={18} color={colors.brand} />
      </View>
    ),
  } satisfies CheckoutPaymentRow;
}

export function cardPaymentLeading() {
  return (
    <View style={styles.leadingCard}>
      <PaymentLogos height={12} />
    </View>
  );
}

export function instapayPaymentLeading() {
  return (
    <View style={styles.leadingCard}>
      <BrandLogo brand="instapay" height={11} />
    </View>
  );
}

export function cashPaymentLeading() {
  return (
    <View style={styles.leadingCard}>
      <Banknote size={18} color={colors.success} />
    </View>
  );
}

export function applePayPaymentLeading() {
  return <ApplePayMark height={14} />;
}

export function googlePayPaymentLeading() {
  return <GooglePayMark height={14} />;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingHorizontal: space.lg,
    paddingVertical: 2,
    ...shadow.card,
  },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    flexShrink: 0,
  },
  appliedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    flexShrink: 0,
  },
  leadingTint: {
    width: 48,
    height: 32,
    borderRadius: radius.md,
    backgroundColor: colors.brandTint,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  leadingCard: {
    minWidth: 48,
    height: 32,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xs,
    flexShrink: 0,
  },
});
