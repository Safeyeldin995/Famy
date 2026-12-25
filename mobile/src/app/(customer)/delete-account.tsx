import { useEffect, useMemo, useState } from "react";
import { router, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { View, TextInput, StyleSheet, Pressable } from "react-native";
import { Page } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, selectionControl, shadow, space } from "@/ui/theme";
import { supabase } from "@/lib/supabase";
import { revokeActivePushToken } from "@/lib/push";
import { requestMobileAccountDeletion } from "@/lib/accountDeletion";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { bodyTextInputProps } from "@/ui/a11y";
import { money } from "@/lib/presentation";
import { Check } from "lucide-react-native";

type DeletionCheck = { ok: boolean; reason?: string; wallet_forfeit_amount?: number };

/** Reasons with their own message below; any other one gets the general message. */
const REASONS_WITH_OWN_TEXT = [
  "active_bookings",
  "funds_owed_to_user",
  "unpaid_balance",
  "admin",
  "not_authenticated",
  "check_failed",
];

function leaveTo(backTo: Href) {
  if (router.canGoBack()) router.back();
  else router.navigate(backTo);
}

export default function DeleteAccountScreen({
  backTo = "/profile" as Href,
  supportTo = "/help" as Href,
}: {
  backTo?: Href;
  supportTo?: Href;
}) {
  const { t, i18n } = useTranslation();
  const [check, setCheck] = useState<DeletionCheck | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [walletForfeitConfirmed, setWalletForfeitConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const confirmWord = t("accountDeletion.confirmWord");
  const confirmMatches = useMemo(
    () => confirmText.trim() === confirmWord,
    [confirmText, confirmWord],
  );

  const runDeletionCheck = async () => {
    setCheck(null);
    const { data, error } = await supabase.rpc("account_deletion_check");
    if (error) {
      const message = error.message ?? "";
      const authFailure =
        error.code === "PGRST301" ||
        error.code === "42501" ||
        /jwt|not[_ ]authenticated|auth/i.test(message);
      setCheck({ ok: false, reason: authFailure ? "not_authenticated" : "check_failed" });
      return;
    }
    setCheck((data ?? { ok: false, reason: "not_authenticated" }) as DeletionCheck);
  };

  useEffect(() => {
    void runDeletionCheck();
  }, []);

  const blockedReason = !check?.ok ? check?.reason : undefined;
  const walletForfeitAmount =
    check?.ok && check.wallet_forfeit_amount != null ? Number(check.wallet_forfeit_amount) : 0;
  const needsWalletForfeitConfirm = walletForfeitAmount > 0.005;

  const onDelete = async () => {
    if (!confirmMatches || !check?.ok) return;
    if (needsWalletForfeitConfirm && !walletForfeitConfirmed) return;
    setBusy(true);
    setErrorKey(null);
    try {
      const result = await requestMobileAccountDeletion({
        confirmWalletForfeit: needsWalletForfeitConfirm && walletForfeitConfirmed,
      });
      if (!result.ok) {
        setErrorKey(`accountDeletion.errors.${result.error}`);
        return;
      }
      await revokeActivePushToken();
      await supabase.auth.signOut();
      router.replace("/login");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title={t("accountDeletion.title")}
      header={
        <CustomerPageHeader
          title={t("accountDeletion.title")}
          backTo={backTo}
          onBack={() => leaveTo(backTo)}
        />
      }
      contentStyle={{ gap: space.xxl }}
    >
      <Text tone="muted">{t("accountDeletion.intro")}</Text>
      <View style={styles.card}>
        <Text weight="bold">{t("accountDeletion.deletedTitle")}</Text>
        {(t("accountDeletion.deletedItems", { returnObjects: true }) as string[]).map((item) => (
          <Text key={item} tone="muted" size="sm">
            • {item}
          </Text>
        ))}
      </View>
      <View style={styles.card}>
        <Text weight="bold">{t("accountDeletion.keptTitle")}</Text>
        <Text tone="muted" size="sm">
          {t("accountDeletion.keptBody")}
        </Text>
      </View>
      {!check && (
        <Text size="sm" tone="muted">
          {t("accountDeletion.checking")}
        </Text>
      )}
      {blockedReason === "not_authenticated" && (
        <>
          <Text tone="danger">{t("accountDeletion.errors.unauthorized")}</Text>
          <Button
            variant="secondary"
            label={t("common.retry")}
            onPress={() => void runDeletionCheck()}
          />
        </>
      )}
      {blockedReason === "check_failed" && (
        <>
          <Text tone="danger">{t("accountDeletion.errors.checkFailed")}</Text>
          <Button
            variant="secondary"
            label={t("common.retry")}
            onPress={() => void runDeletionCheck()}
          />
        </>
      )}
      {blockedReason === "active_bookings" ? (
        <Text tone="danger">{t("accountDeletion.blockedActiveBookings")}</Text>
      ) : null}
      {blockedReason === "funds_owed_to_user" ? (
        <Text tone="danger">{t("accountDeletion.blockedFundsOwed")}</Text>
      ) : null}
      {blockedReason === "unpaid_balance" ? (
        <Text tone="danger">{t("accountDeletion.blockedUnpaid")}</Text>
      ) : null}
      {blockedReason && !REASONS_WITH_OWN_TEXT.includes(blockedReason) ? (
        <>
          <Text tone="danger">
            {t(
              blockedReason === "under_review"
                ? "accountDeletion.blockedUnderReview"
                : "accountDeletion.blockedOther",
            )}
          </Text>
          <Button
            variant="secondary"
            label={t("bookingUx.contactSupport")}
            onPress={() => router.push(supportTo)}
          />
        </>
      ) : null}
      {blockedReason === "admin" ? (
        <Text tone="danger">{t("accountDeletion.blockedAdmin")}</Text>
      ) : null}
      {check?.ok && needsWalletForfeitConfirm ? (
        <View style={styles.warnCard}>
          <Text weight="bold">
            {t("accountDeletion.walletForfeitWarning", {
              amount: money(walletForfeitAmount, i18n.language),
            })}
          </Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: walletForfeitConfirmed }}
            accessibilityLabel={t("accountDeletion.walletForfeitConfirm")}
            onPress={() => setWalletForfeitConfirmed((v) => !v)}
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              gap: space.sm,
              minHeight: 44,
              padding: space.md,
              borderRadius: radius.lg,
              ...(walletForfeitConfirmed
                ? selectionControl.selected
                : { backgroundColor: colors.surface2 }),
            }}
          >
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: walletForfeitConfirmed ? colors.brand : colors.border,
                backgroundColor: walletForfeitConfirmed ? colors.brandTint : colors.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {walletForfeitConfirmed ? (
                <Check size={14} color={colors.brand} accessibilityElementsHidden />
              ) : null}
            </View>
            <Text size="sm" style={{ flex: 1 }}>
              {t("accountDeletion.walletForfeitConfirm")}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {check?.ok ? (
        <>
          <Text>{t("accountDeletion.typeConfirm", { word: confirmWord })}</Text>
          <TextInput
            {...bodyTextInputProps()}
            accessibilityLabel={t("accountDeletion.typeConfirm", { word: confirmWord })}
            style={styles.input}
            value={confirmText}
            onChangeText={setConfirmText}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Text size="xs" tone="muted">
            {t("accountDeletion.confirmHint")}
          </Text>
        </>
      ) : null}
      {errorKey ? (
        <Text tone="danger">{t([errorKey, "accountDeletion.errors.deletion_blocked"])}</Text>
      ) : null}
      <Button
        style={{ backgroundColor: colors.destructive }}
        label={busy ? t("accountDeletion.deleting") : t("accountDeletion.deleteButton")}
        disabled={
          !check?.ok ||
          !confirmMatches ||
          busy ||
          (needsWalletForfeitConfirm && !walletForfeitConfirmed)
        }
        onPress={() => void onDelete()}
      />
      <Button
        variant="secondary"
        label={t("common.cancel")}
        disabled={busy}
        onPress={() => leaveTo(backTo)}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  warnCard: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space.md,
    color: colors.foreground,
  },
});
