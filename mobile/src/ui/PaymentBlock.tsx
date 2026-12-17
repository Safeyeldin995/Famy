import * as DocumentPicker from "expo-document-picker";
import { runPaymobReturnPolling } from "@shared/paymob/paymobReturnPolling";
import { useEffect, useState, useCallback, useRef } from "react";
import { AppState, Linking, Pressable, View } from "react-native";
import { instapayConfig } from "@shared/payout/payoutMethods";
import { refundedToWallet, refundOwed, transferAwaitingConfirmation } from "@shared/payments/refundOwed";
import { COMPLETED_PAYMENT_KEY, completedPaymentState } from "@shared/payments/completedPaymentState";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useBookingPayment } from "@/lib/queries";
import {
  useActivePaymentMethods,
  useCreatePayment,
  type PaymentMethodRow,
} from "@/lib/bookingQueries";
import { logPaymentSuccessOnce } from "@/lib/analyticsPaymentSuccess";
import { supabase } from "@/lib/supabase";
import {
  clearPayment,
  peekPayment,
  startPaymob,
  uploadProof,
  openProof,
} from "@/lib/mobilePayments";
import { type PendingPaymentSelection } from "@/lib/bookingPure";
import { bookingAwaitingTeacher, canPayBookingNow } from "@shared/booking/canPayNow";
import { QueryState, moneyTextStyle, ui } from "./Page";
import { space } from "./theme";
import { Button } from "./Button";
import { Text } from "./Text";
import { useToast } from "./Toast";
import { BrandLogo, PaymentLogos } from "./PaymentLogos";
import { money } from "@/lib/presentation";
import { useWalletBalances } from "@/lib/walletQueries";
import { walletSplitView } from "@/lib/customerCasesPure";
import { walletAlreadyApplied } from "@shared/booking/walletCheckout";
import { paymentBlockMessage } from "@shared/booking/paymentBlockMessage";
import {
  paymobChannelForPaymentBlock,
  resolvePaymobCheckoutChannelForPayment,
} from "@/lib/paymobPaymentChannel";

export function PaymentBlock({
  bookingId,
  status,
  total,
  refetchBooking,
  serviceMode,
  surface = "card",
}: {
  bookingId: string;
  status: string;
  total: number | null;
  refetchBooking: () => Promise<unknown>;
  /** When online, cash is never offered (server rejects prepaid-only). */
  serviceMode?: string | null;
  surface?: "card" | "plain";
}) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  // Closed bookings also load a refunded attempt, so the wallet-refund notice can show.
  const q = useBookingPayment(bookingId, {
    includeRefunded: status === "cancelled" || status === "no_show",
  });
  const methods = useActivePaymentMethods();
  const create = useCreatePayment();
  const wallet = useWalletBalances();
  const recoveryStarted = useRef(false);
  const [selection, setSelection] = useState<PendingPaymentSelection | null>(null);
  const [busy, setBusy] = useState(false);
  // Separate spinners for the two receipt pickers (issue 742).
  const [uploading, setUploading] = useState<"image" | "pdf" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  // An online lesson is paid only after the teacher accepts it.
  const awaitingTeacher = bookingAwaitingTeacher({ status, serviceMode });
  const paymentEligible = canPayBookingNow({ status, serviceMode });
  useEffect(() => {
    let live = true;
    peekPayment(bookingId)
      .then((v) => {
        if (live) setSelection(v);
      })
      .catch(() => {
        if (live) setError(t("bookFlow.paymentFailed"));
      });
    return () => {
      live = false;
    };
  }, [bookingId, t]);
  const qc = useQueryClient();
  const refetchPayment = q.refetch;
  const refetchWallet = wallet.refetch;
  // The wallet balance is part of what this card promises, so it is refreshed with
  // the payment: on mount, on app focus, and after every checkout attempt. Wallet
  // entries are invalidated too, because a checkout may have spent from them.
  const refresh = useCallback(async () => {
    void qc.invalidateQueries({ queryKey: ["customer-wallet-entries"] });
    await Promise.all([refetchPayment(), refetchBooking(), refetchWallet()]);
  }, [qc, refetchPayment, refetchBooking, refetchWallet]);
  useEffect(() => {
    void refetchWallet();
  }, [refetchWallet]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => sub.remove();
  }, [refresh]);
  const p = q.data;
  const legacy =
    p && !p.payment_method_type ? methods.data?.find((m) => m.code === p.method) : null;
  const type = p?.payment_method_type ?? legacy?.method_type;
  const statusRef = useRef<string | undefined>(undefined);
  statusRef.current = p?.status;
  useEffect(() => {
    if (p?.status === "captured" && p?.id) {
      void logPaymentSuccessOnce(p.id);
    }
  }, [p?.status, p?.id]);
  useEffect(
    () =>
      runPaymobReturnPolling({
        enabled: true,
        isOnline: type === "online",
        getPaymentStatus: () => statusRef.current,
        refetch: refresh,
      }),
    [bookingId, type, refresh],
  );
  const snapshot = p?.payment_method_snapshot as {
    instructions_ar?: string;
    instructions_en?: string;
    public_config?: { handle?: string; note?: string };
  } | null;
  const snap = instapayConfig(snapshot?.public_config ?? legacy?.public_config);
  // Payments made before the link existed fall back to the method's current settings.
  const live = instapayConfig(methods.data?.find((m) => m.code === p?.method)?.public_config);
  const handle = snap.handle || live.handle;
  const note = snap.note || live.note;
  // Only InstaPay gets the "Open InstaPay" button.
  const refundInput = {
    paymentStatus: p?.status,
    methodType: type,
    proofPath: p?.proof_path,
    metadata: (p?.metadata ?? null) as Record<string, unknown> | null,
    bookingStatus: status,
  };
  const refundOnTheWay = refundOwed(refundInput);
  const transferUnconfirmed = transferAwaitingConfirmation(refundInput);
  const refundInWallet = refundedToWallet(refundInput);
  const payLink = p?.method === "instapay" ? snap.payLink || live.payLink : "";
  const paymobChannel = paymobChannelForPaymentBlock({ payment: p, selection });
  // The Paymob checkout route spends the wallet balance first (server side);
  // show the customer that split before they pay.
  const walletView = walletSplitView({
    eligible: type === "online" && p?.status === "pending" && !walletAlreadyApplied(p?.metadata),
    total: p?.amount ?? total,
    available: wallet.data?.available_amount,
    balanceFetching: wallet.isFetching,
    balanceOk: wallet.isSuccess,
  });
  const split =
    walletView.kind === "split" ? walletView : { walletPart: 0, cardPart: 0, walletOnly: false };
  async function checkout() {
    setBusy(true);
    setError("");
    try {
      await startPaymob(bookingId, p?.id, paymobChannel);
      await refresh();
      setMessage(t("mobileBooking.paymentRefresh"));
    } catch (e) {
      setError(paymentBlockMessage(e) ?? t("payment.paymobStartFailed"));
    } finally {
      setBusy(false);
    }
  }
  async function recover() {
    if (!selection) return;
    await startNewPayment({
      paymentMethodId: selection.paymentMethodId,
      methodType: selection.methodType,
      paymobChannel: selection.paymobChannel,
    });
  }

  async function startNewPayment(method: {
    paymentMethodId: string;
    methodType: PendingPaymentSelection["methodType"];
    paymobChannel?: PendingPaymentSelection["paymobChannel"];
  }) {
    if (
      !paymentEligible ||
      total == null ||
      !Number.isFinite(Number(total)) ||
      Number(total) <= 0
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (p?.status === "rejected") {
        // The wallet money held by the rejected attempt must be released before a
        // new attempt is created; otherwise the new checkout would double-count it.
        const { error: releaseError } = await supabase.rpc(
          "customer_release_booking_checkout_wallet",
          { p_booking_id: bookingId },
        );
        if (releaseError) throw releaseError;
      }
      const payment = await create.mutateAsync({
        bookingId,
        paymentMethodId: method.paymentMethodId,
        methodType: method.methodType,
      });
      await clearPayment(bookingId);
      setSelection(null);
      await refresh();
      if (method.methodType === "online") {
        await startPaymob(
          bookingId,
          payment.id,
          resolvePaymobCheckoutChannelForPayment({
            metadata: payment.metadata,
            selectionChannel: method.paymobChannel,
          }),
        );
        await refresh();
      }
    } catch (e) {
      setError(paymentBlockMessage(e) ?? t("bookFlow.paymentFailed"));
    } finally {
      setBusy(false);
    }
  }

  function onPickMethod(m: PaymentMethodRow) {
    void startNewPayment({
      paymentMethodId: m.id,
      methodType: m.method_type,
    });
  }

  const repayMethods =
    serviceMode === "online"
      ? (methods.data ?? []).filter((m) => m.method_type !== "cash")
      : (methods.data ?? []);

  const canChoosePaymentMethod =
    paymentEligible &&
    total != null &&
    Number.isFinite(Number(total)) &&
    Number(total) > 0 &&
    ((!p && !q.isLoading) || p?.status === "rejected");
  useEffect(() => {
    if (
      selection &&
      !p &&
      !q.isLoading &&
      !q.isError &&
      !recoveryStarted.current &&
      paymentEligible &&
      total != null &&
      Number.isFinite(Number(total)) &&
      Number(total) > 0
    ) {
      recoveryStarted.current = true;
      void recover();
    }
    // One automatic attempt; errors remain visible and the customer can retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, p, q.isLoading, q.isError, status, total]);
  async function receipt(pdf = false) {
    setError("");
    try {
      let asset: {
        uri: string;
        fileName?: string | null;
        mimeType?: string | null;
        fileSize?: number;
      };
      if (pdf) {
        const result = await DocumentPicker.getDocumentAsync({
          type: "application/pdf",
          multiple: false,
          copyToCacheDirectory: true,
        });
        if (result.canceled) return;
        const a = result.assets[0];
        asset = { uri: a.uri, fileName: a.name, mimeType: a.mimeType, fileSize: a.size };
      } else {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 1,
        });
        if (result.canceled) return;
        asset = result.assets[0];
      }
      setBusy(true);
      setUploading(pdf ? "pdf" : "image");
      await uploadProof(bookingId, p.id, asset);
      await q.refetch();
      setMessage(t("payment.receiptUploaded"));
    } catch (e) {
      setError(
        t(
          e instanceof Error && e.message === "fileTooLarge"
            ? "payment.fileTooLarge"
            : "payment.uploadFailed",
        ),
      );
    } finally {
      setBusy(false);
      setUploading(null);
    }
  }
  // InstaPay errors show right under the buttons the customer pressed, not at the top (issue 742).
  const inlineFeedback = type === "manual_transfer";
  const feedback = (
    <>
      {error ? <Text tone="danger">{error}</Text> : null}
      {message ? <Text tone="brand">{message}</Text> : null}
    </>
  );
  if (awaitingTeacher) {
    return (
      <View
        testID="payment-awaiting-teacher"
        style={surface === "card" ? ui.card : { gap: space.md }}
      >
        <Text size="h2" weight="bold">
          {t("payment.title")}
        </Text>
        <Text weight="bold">{t("onlineLesson.awaitingTeacher")}</Text>
        <Text size="sm" tone="muted">
          {t("onlineLesson.awaitingTeacherHint")}
        </Text>
      </View>
    );
  }
  return (
    <View style={surface === "card" ? ui.card : { gap: space.md }}>
      <Text size="h2" weight="bold">
        {t("payment.title")}
      </Text>
      <QueryState query={q} />
      {inlineFeedback ? null : feedback}
      {!p && !q.isLoading && !q.isError && (
        <>
          <Text>{t(selection ? "bookFlow.paymentDeferred" : "payment.noneRecorded")}</Text>
          {selection &&
            paymentEligible &&
            total != null &&
            Number.isFinite(Number(total)) &&
            Number(total) > 0 && (
              <Button label={t("common.retry")} loading={busy} onPress={() => void recover()} />
            )}
        </>
      )}
      {p && (
        <>
          <Text>
            {(i18n.language === "ar"
              ? p.payment_method_name_ar || legacy?.name_ar
              : p.payment_method_name_en || legacy?.name_en) || t("payment.title")}
          </Text>
          <Text>{t(`payment.status.${p.status}`)}</Text>
          {status === "completed" && completedPaymentState(p) ? (
            <Text tone={completedPaymentState(p) === "confirmed" ? "brand" : "muted"} weight="bold">
              {t(COMPLETED_PAYMENT_KEY[completedPaymentState(p)!])}
            </Text>
          ) : (
            !paymentEligible &&
            (p.status === "pending" || p.status === "pending_review") && (
              <Text tone="muted">{t("payment.closedBooking")}</Text>
            )
          )}
          {refundOnTheWay && <Text weight="bold">{t("payment.refundOnTheWay")}</Text>}
          {transferUnconfirmed && <Text weight="bold">{t("payment.cancelledTransferUnderReview")}</Text>}
          {refundInWallet && <Text weight="bold">{t("payment.refundedToWallet")}</Text>}
          <Text style={moneyTextStyle(i18n.language)}>{money(p.amount, i18n.language)}</Text>
          <Text>
            {(i18n.language === "ar" ? snapshot?.instructions_ar : snapshot?.instructions_en) ??
              (i18n.language === "ar" ? legacy?.instructions_ar : legacy?.instructions_en) ??
              ""}
          </Text>
          {type === "cash" && <Text>{t("mobileBooking.cashNext")}</Text>}
          {type === "manual_transfer" && (
            <>
              {p.method === "instapay" && <BrandLogo brand="instapay" height={16} />}
              {paymentEligible && p.status === "pending_review" && !p.proof_path && (
                <Text weight="bold">
                  {t("payment.instapayStep1", { amount: money(p.amount, i18n.language) })}
                </Text>
              )}
              {paymentEligible && payLink && p.status === "pending_review" && !p.proof_path && (
                <Button
                  label={t("payment.openInstapay")}
                  onPress={() => {
                    void Linking.openURL(payLink).catch(() =>
                      setError(t("payment.cannotOpenInstapay")),
                    );
                  }}
                />
              )}
              {handle && (
                <View style={{ gap: space.xs }}>
                  <Text size="sm" tone="muted">
                    {t("payment.instapayAddressLabel")}
                  </Text>
                  <Text weight="bold" style={ui.ltr} selectable>
                    {handle}
                  </Text>
                  <Button
                    variant="secondary"
                    label={t("payment.copyAddress")}
                    onPress={() => {
                      setError("");
                      void Clipboard.setStringAsync(handle)
                        .then((ok) => {
                          if (!ok) throw new Error();
                          toast.show(t("payment.addressCopied"));
                        })
                        .catch(() => setError(t("common.somethingWentWrong")));
                    }}
                  />
                </View>
              )}
              {note && <Text>{note}</Text>}
              {paymentEligible && p.status === "pending_review" && !p.proof_path && (
                <>
                  <Text weight="bold">{t("payment.instapayStep2")}</Text>
                  <Button
                    label={t("payment.uploadReceiptPhoto")}
                    loading={uploading === "image"}
                    disabled={busy && uploading !== "image"}
                    onPress={() => void receipt()}
                  />
                  <Button
                    variant="ghost"
                    label={t("payment.uploadPdfLink")}
                    loading={uploading === "pdf"}
                    disabled={busy && uploading !== "pdf"}
                    onPress={() => void receipt(true)}
                  />
                </>
              )}
              {feedback}
            </>
          )}
          {type === "manual_transfer" && p.proof_path && !refundOnTheWay && (
            <>
              <Text>
                {t(
                  p.status === "pending_review"
                    ? "payment.awaitingReview"
                    : "payment.receiptUploaded",
                )}
              </Text>
              <Button
                variant="secondary"
                label={t("payment.viewReceipt")}
                onPress={() =>
                  void openProof(p.proof_path).catch(() => setError(t("payment.cannotOpenReceipt")))
                }
              />
            </>
          )}
          {p.status === "rejected" && (
            <>
              <Text tone="danger">{t("payment.rejectedTitle")}</Text>
              {p.rejection_reason && <Text>{p.rejection_reason}</Text>}
              <Text>{t("payment.rejectedRetry")}</Text>
            </>
          )}
          {type === "online" && (
            <>
              <PaymentLogos />
              {paymentEligible && p.status === "pending" && walletView.kind === "checking" && (
                <Text size="sm" tone="muted">
                  {t("payment.walletChecking")}
                </Text>
              )}
              {paymentEligible && p.status === "pending" && walletView.kind === "split" && (
                <Text weight="bold" style={moneyTextStyle(i18n.language)}>
                  {split.walletOnly
                    ? t("payment.walletCoversAll", {
                        wallet: money(split.walletPart, i18n.language),
                      })
                    : t("payment.walletWillCover", {
                        wallet: money(split.walletPart, i18n.language),
                        card: money(split.cardPart, i18n.language),
                      })}
                </Text>
              )}
              {paymentEligible && p.status === "pending" && (
                <Button
                  testID="pay-wallet"
                  label={t(split.walletOnly ? "payment.payWithWallet" : "mobileBooking.payOnline")}
                  loading={busy}
                  onPress={() => void checkout()}
                />
              )}
              <Button
                variant="secondary"
                label={t("mobileBooking.refreshStatus")}
                onPress={() => void refresh().catch(() => setError(t("common.somethingWentWrong")))}
              />
            </>
          )}
        </>
      )}
      {canChoosePaymentMethod && repayMethods.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text weight="bold">{t("payment.title")}</Text>
          {repayMethods.map((m) => (
            <Pressable
              key={m.id}
              accessibilityRole="radio"
              accessibilityLabel={(i18n.language === "ar" ? m.name_ar : m.name_en) || m.code}
              disabled={busy}
              onPress={() => onPickMethod(m)}
              style={({ pressed }) => [
                ui.optionCard,
                ui.choice,
                pressed && ui.pressed,
                busy && { opacity: 0.6 },
              ]}
            >
              <Text weight="bold">
                {(i18n.language === "ar" ? m.name_ar : m.name_en) || m.code}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
