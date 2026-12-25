import { readFailed } from "@shared/query/readPolicy";
import { useState } from "react";
import { paymentStatusText } from "@shared/payments/paymentBlockModel";
import { View, Pressable, TextInput, Modal } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";
import { Eye } from "lucide-react-native";
import {
  getSignedProofUrl,
  useBookingPayment,
  useCapturePayment,
  useRejectPayment,
} from "@/lib/provider/payments";
import { cashToCollect } from "@shared/payments/cashToCollect";
import { money } from "@/lib/presentation";
import { providerPaymentErrorKey } from "@/lib/serverErrorMessages";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { SheetKeyboardView } from "@/ui/SheetKeyboardView";
import { colors, fonts, radius, space } from "@/ui/theme";
import { proCard } from "./cards";
import { bodyTextInputProps } from "../a11y";

function paymentErrorMessage(error: unknown, t: (key: string) => string) {
  return t(providerPaymentErrorKey(error));
}

export function ProviderPaymentBlock({
  bookingId,
  bookingStatus,
}: {
  bookingId: string;
  bookingStatus: string;
}) {
  const { t, i18n } = useTranslation();
  const q = useBookingPayment(bookingId);
  const capture = useCapturePayment();
  const reject = useRejectPayment();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [proofError, setProofError] = useState<string | null>(null);
  const p = q.data as Record<string, unknown> | null | undefined;
  // Never hide the payment (and the cash to collect) silently when it fails to load.
  if (readFailed(q)) {
    return (
      <View style={proCard.card} testID="provider-payment-error" accessibilityLiveRegion="polite">
        <Text tone="danger">{t("payment.providerLoadFailed")}</Text>
        <Button
          variant="secondary"
          label={t("common.retry")}
          loading={q.isFetching}
          onPress={() => void q.refetch()}
        />
      </View>
    );
  }
  if (!p) return null;

  const methodType =
    (p.payment_method_type as string | null) ??
    (p.method === "cash" ? "cash" : p.method === "instapay" ? "manual_transfer" : null);
  const isOnline = methodType === "online";
  const isManual = methodType === "manual_transfer";
  const isCash = methodType === "cash";
  const captureAllowed = bookingStatus === "completed";
  const collectCash = cashToCollect(
    { methodType, paymentStatus: p.status as string, paymentAmount: p.amount as number | string | null },
    bookingStatus,
  );
  const canAct = !isOnline && (p.status === "pending" || p.status === "pending_review");
  const name = i18n.language.startsWith("ar")
    ? (p.payment_method_name_ar as string) || (p.payment_method_name_en as string)
    : (p.payment_method_name_en as string) || (p.payment_method_name_ar as string);

  const openProof = async () => {
    const path = p.proof_path as string | null;
    if (!path) return;
    setProofError(null);
    try {
      const url = await getSignedProofUrl(path);
      await WebBrowser.openBrowserAsync(url);
    } catch {
      setProofError(t("common.somethingWentWrong"));
    }
  };

  return (
    <View style={proCard.card}>
      <View style={proCard.row}>
        <Text weight="heavy">{name || t("payment.title")}</Text>
        <Text weight="heavy" tone="brand">
          {money(Number(p.amount ?? 0), i18n.language)}
        </Text>
      </View>
      <Text tone="muted" size="sm">
        {paymentStatusText(p.status, t)}
      </Text>
      {collectCash != null ? (
        <View style={{ gap: space.xs }} testID="cash-to-collect">
          <View style={proCard.row}>
            <Text weight="bold">{t("payment.cashToCollect")}</Text>
            <Text weight="heavy">{money(collectCash, i18n.language)}</Text>
          </View>
          <Text tone="muted" size="sm">
            {t("payment.cashToCollectHint")}
          </Text>
        </View>
      ) : null}
      {p.proof_path && p.status === "pending_review" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("payment.viewReceipt")}
          onPress={() => void openProof()}
          style={[proCard.row, { justifyContent: "center", minHeight: 44 }]}
        >
          <Eye size={18} color={colors.brand} />
          <Text weight="bold" tone="brand">
            {t("payment.viewReceipt")}
          </Text>
        </Pressable>
      ) : null}
      {proofError ? (
        <Text tone="danger" size="sm">
          {proofError}
        </Text>
      ) : null}
      {isManual && (p.status === "pending" || p.status === "pending_review") ? (
        <Text tone="muted" size="sm">
          {t("payment.famyReviewingTransfer")}
        </Text>
      ) : null}
      {canAct && isCash ? (
        <View style={{ gap: space.sm }}>
          {captureAllowed ? (
            <Button
              label={t("payment.markReceived")}
              loading={capture.isPending}
              onPress={() => capture.mutate({ paymentId: String(p.id), bookingId })}
            />
          ) : (
            <Text tone="muted" size="sm">
              {t("payment.waitingForCompletion")}
            </Text>
          )}
          {captureAllowed ? (
            <Button
              variant="secondary"
              label={t("payment.reject")}
              onPress={() => setRejectOpen(true)}
            />
          ) : null}
        </View>
      ) : null}
      {capture.isError ? (
        <Text tone="danger" size="sm" accessibilityLiveRegion="polite">
          {paymentErrorMessage(capture.error, t)}
        </Text>
      ) : null}
      {p.status === "captured" ? (
        <Text tone="brand" weight="bold">
          {t("payment.confirmed")}
        </Text>
      ) : null}
      <Modal visible={rejectOpen} transparent animationType="fade">
        <SheetKeyboardView
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.4)",
            justifyContent: "center",
            paddingHorizontal: space.lg,
          }}
        >
          <View style={[proCard.card, { gap: space.md }]}>
            <Text weight="heavy">{t("payment.rejectDialogTitle")}</Text>
            <Text tone="muted" size="sm">
              {t("payment.rejectDialogBody")}
            </Text>
            <TextInput
              {...bodyTextInputProps()}
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder={t("payment.rejectReasonPlaceholder")}
              placeholderTextColor={colors.muted}
              multiline
              style={{
                minHeight: 80,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: radius.md,
                padding: space.md,
                fontFamily: (i18n.language === "ar" ? fonts.ar : fonts.en).bold,
                color: colors.foreground,
              }}
            />
            {reject.isError ? (
              <Text tone="danger" size="sm">
                {paymentErrorMessage(reject.error, t)}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <Button
                variant="secondary"
                label={t("payment.cancel")}
                onPress={() => setRejectOpen(false)}
                style={{ flex: 1 }}
              />
              <Button
                label={t("payment.confirmReject")}
                loading={reject.isPending}
                onPress={() =>
                  reject.mutate(
                    { paymentId: String(p.id), bookingId, reason: rejectReason || undefined },
                    { onSuccess: () => setRejectOpen(false) },
                  )
                }
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </SheetKeyboardView>
      </Modal>
    </View>
  );
}
