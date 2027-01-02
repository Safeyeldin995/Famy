import { readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import { paymentPresentation } from "@/lib/booking/paymentPresentation";
/**
 * Shared payment status card used on customer + provider + admin booking views.
 * Renders method/status, manual-transfer instructions + proof upload (customer
 * only when pending_review), and confirm/reject actions (provider on booking + admin).
 * Method name/instructions/receiver info come from the payment's own immutable
 * payment_method_* snapshot columns — never a live lookup — so later admin edits
 * to a payment method never change how a historical payment reads. Rows created
 * before this snapshot existed fall back to the current active method config
 * matched by the legacy `method` enum, best-effort only.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import {
  useBookingPayment,
  useUploadPaymentProof,
  useCapturePayment,
  useRejectPayment,
  getSignedProofUrl,
  useCreatePayment,
  mapPaymentInsertError,
} from "@/lib/db/payment-queries";
import { useActivePaymentMethods } from "@/lib/db/payment-methods-queries";
import {
  checkoutButtonKey,
  checkoutWalletSplit,
  completedPaymentKey,
  paidMethodLabel,
  paymentStatusText,
  walletSplitLine,
} from "@/lib/payments/paymentBlockModel";
import { useCustomerWalletBalances } from "@/lib/db/customer-wallet-queries";
import {
  clearPendingPayment,
  type PendingPaymentSelection,
} from "@/lib/booking/post-create-payment";
import { redirectToPaymobCheckout } from "@/lib/paymob/paymobRedirect";
import { bookingAwaitingTeacher, canPayBookingNow } from "@/lib/booking/canPayNow";
import { runPaymobReturnPolling } from "@/lib/paymob/paymobReturnPolling";
import type { Tables } from "@/integrations/supabase/types";
import { Card, Badge } from "@/components/famio/ui";
import { formatEGP } from "@/lib/utils";
import { currentLang } from "@/lib/i18n";
import {
  Banknote,
  Upload,
  Check,
  X,
  Eye,
  Copy,
  ShieldCheck,
  Wallet,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { instapayConfig } from "@/lib/payout/payoutMethods";
import { cashToCollect } from "@/lib/payments/cashToCollect";
import {
  moneyHeldPendingAdminReview,
  refundedToWallet,
  refundOwed,
  transferAwaitingConfirmation,
} from "@/lib/payments/refundOwed";

export type ViewerRole = "customer" | "provider" | "admin";

function statusTone(s: string) {
  if (s === "captured") return "mint" as const;
  if (s === "rejected") return "coral" as const;
  return "muted" as const;
}

export function PaymentBlock({
  bookingId,
  viewer,
  bookingStatus,
  authoritativePriceTotal,
  pendingPaymentSelection,
  paymobReturn,
  autoStartPaymobCheckout,
  embedded = false,
  serviceMode,
}: {
  bookingId: string;
  viewer: ViewerRole;
  /** Booking's current lifecycle status — capture is DB-gated on 'completed', this mirrors that in the UI. */
  bookingStatus?: string;
  /** When online, cash is never offered (server rejects prepaid-only). */
  serviceMode?: string | null;
  /** Authoritative booking total from the database — required before deferred payment recovery can run. */
  authoritativePriceTotal?: number | null;
  /** Wizard-stashed payment method when post-create booking fetch was degraded. */
  pendingPaymentSelection?: PendingPaymentSelection | null;
  /** Customer returned from Paymob hosted checkout — poll until webhook updates status. */
  paymobReturn?: boolean;
  /** After deferred payment recovery for online, jump straight to Paymob checkout. */
  autoStartPaymobCheckout?: boolean;
  /** Embed the unchanged payment actions in a parent booking-total card. */
  embedded?: boolean;
}) {
  const Container = embedded ? "div" : Card;
  const q = useBookingPayment(bookingId, { providerSafe: viewer === "provider" });
  const createPayment = useCreatePayment();
  const activeMethodsQ = useActivePaymentMethods();
  // D3: the card checkout spends the wallet first; show that split before paying (same as the app).
  const walletQ = useCustomerWalletBalances({ enabled: viewer === "customer" });
  const upload = useUploadPaymentProof();
  const capture = useCapturePayment();
  const reject = useRejectPayment();
  const { t } = useTranslation();
  const lang = currentLang();
  const [rejectReason, setRejectReason] = useState("");
  const [showReject, setShowReject] = useState(false);
  const [paymobStarting, setPaymobStarting] = useState(false);
  const recoveryStartedRef = useRef(false);
  const paymobAutoStartedRef = useRef(false);
  const paymentStatusRef = useRef<string | undefined>(undefined);
  const refetchPaymentRef = useRef(q.refetch);
  refetchPaymentRef.current = q.refetch;

  // D2: one rule with the app. An online lesson is paid only after the teacher accepts.
  const payNow = canPayBookingNow({ status: bookingStatus, serviceMode });
  const awaitingTeacher = bookingAwaitingTeacher({ status: bookingStatus, serviceMode });
  const canRecoverDeferredPayment =
    viewer === "customer" &&
    !q.data &&
    !q.isLoading &&
    // Not knowing the payment is not the same as having none: never start one on a failed read.
    !q.isError &&
    !!pendingPaymentSelection &&
    authoritativePriceTotal != null &&
    Number.isFinite(Number(authoritativePriceTotal)) &&
    Number(authoritativePriceTotal) > 0 &&
    payNow;

  useEffect(() => {
    if (!canRecoverDeferredPayment || recoveryStartedRef.current || createPayment.isPending) return;
    recoveryStartedRef.current = true;
    const selection = pendingPaymentSelection!;
    createPayment
      .mutateAsync({
        bookingId,
        paymentMethodId: selection.paymentMethodId,
        methodType: selection.methodType,
      })
      .then(async (payment) => {
        clearPendingPayment(bookingId);
        if (selection.methodType === "online" && payment?.id) {
          setPaymobStarting(true);
          const result = await redirectToPaymobCheckout(bookingId, payment.id);
          if (!result.ok) {
            setPaymobStarting(false);
            toast.error(result.message || t("payment.paymobStartFailed"));
          }
        }
      })
      .catch((e: unknown) => {
        recoveryStartedRef.current = false;
        toast.error(mapPaymentInsertError(e) || t("bookFlow.paymentFailed"));
      });
  }, [bookingId, canRecoverDeferredPayment, createPayment, pendingPaymentSelection, t]);

  const payment = q.data as Tables<"payments"> | null | undefined;
  const legacyFallback =
    payment && !payment.payment_method_type
      ? (activeMethodsQ.data ?? []).find((m) => m.code === payment.method)
      : null;
  const methodType: string | null =
    payment?.payment_method_type ?? legacyFallback?.method_type ?? null;
  const isOnline = methodType === "online";

  useEffect(() => {
    if (!autoStartPaymobCheckout || paymobAutoStartedRef.current || !payment?.id || !isOnline)
      return;
    if (payment.status !== "pending" || viewer !== "customer") return;
    paymobAutoStartedRef.current = true;
    setPaymobStarting(true);
    redirectToPaymobCheckout(bookingId, payment.id).then((result) => {
      if (!result.ok) {
        paymobAutoStartedRef.current = false;
        setPaymobStarting(false);
        toast.error(result.message || t("payment.paymobStartFailed"));
      }
    });
  }, [autoStartPaymobCheckout, bookingId, isOnline, payment?.id, payment?.status, t, viewer]);

  paymentStatusRef.current = payment?.status;

  useEffect(() => {
    if (!paymobReturn || viewer !== "customer" || !isOnline) return;
    return runPaymobReturnPolling({
      enabled: true,
      isOnline,
      getPaymentStatus: () => paymentStatusRef.current,
      refetch: () => refetchPaymentRef.current(),
    });
  }, [paymobReturn, viewer, isOnline, bookingId]);

  if (q.isLoading || (canRecoverDeferredPayment && !q.data)) {
    return (
      <Container className="h-24 animate-pulse p-4">
        <span />
      </Container>
    );
  }

  if (readFailed(q)) {
    return (
      <Container className={embedded ? "" : "p-4"}>
        <QueryError compact onRetry={() => void q.refetch()} />
      </Container>
    );
  }

  if (viewer === "customer" && awaitingTeacher) {
    return (
      <Container className="space-y-1 p-4" data-testid="payment-awaiting-teacher">
        <div className="text-sm font-extrabold">{t("payment.title")}</div>
        <p className="text-sm font-bold">{t("onlineLesson.awaitingTeacher")}</p>
        <p className="text-pro-12 text-muted-foreground">{t("onlineLesson.awaitingTeacherHint")}</p>
      </Container>
    );
  }

  const canCustomerRepay =
    viewer === "customer" &&
    payNow &&
    authoritativePriceTotal != null &&
    Number.isFinite(Number(authoritativePriceTotal)) &&
    Number(authoritativePriceTotal) > 0;

  const startNewPayment = async (input: {
    paymentMethodId: string;
    methodType: "cash" | "manual_transfer" | "online";
  }) => {
    if (!canCustomerRepay) return;
    if (payment?.status === "rejected") {
      const { error: releaseErr } = await (
        supabase.rpc as (name: string, args?: object) => ReturnType<typeof supabase.rpc>
      )("customer_release_booking_checkout_wallet", {
        p_booking_id: bookingId,
      });
      if (releaseErr) {
        toast.error(mapPaymentInsertError(releaseErr));
        return;
      }
    }
    try {
      const created = await createPayment.mutateAsync({
        bookingId,
        paymentMethodId: input.paymentMethodId,
        methodType: input.methodType,
      });
      clearPendingPayment(bookingId);
      await q.refetch();
      if (input.methodType === "online") {
        setPaymobStarting(true);
        const result = await redirectToPaymobCheckout(bookingId, created.id);
        if (!result.ok) {
          setPaymobStarting(false);
          toast.error(result.message || t("payment.paymobStartFailed"));
        }
      } else if (input.methodType === "manual_transfer") {
        // Nothing is uploaded yet: point the customer to the receipt step.
        toast.success(t("payment.transferStarted"));
      } else {
        toast.success(t("payment.methodSaved"));
      }
    } catch (e: unknown) {
      toast.error(mapPaymentInsertError(e));
    }
  };

  const repayMethods =
    serviceMode === "online"
      ? (activeMethodsQ.data ?? []).filter((m) => m.method_type !== "cash")
      : (activeMethodsQ.data ?? []);

  const paymentMethodChooser =
    canCustomerRepay && repayMethods.length > 0 ? (
      <div className="space-y-2 border-t border-border pt-3">
        <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          {t("bookFlow.choosePaymentMethod")}
        </div>
        <div className="flex flex-col gap-2">
          {repayMethods.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={createPayment.isPending || paymobStarting}
              onClick={() =>
                void startNewPayment({ paymentMethodId: m.id, methodType: m.method_type })
              }
              className="flex h-11 items-center justify-center rounded-2xl border border-border bg-surface-2 text-sm font-extrabold disabled:opacity-50"
            >
              {lang === "ar" ? m.name_ar : m.name_en}
            </button>
          ))}
        </div>
      </div>
    ) : null;

  const p = payment;
  if (!p) {
    return (
      <Container className={embedded ? "" : "p-4"}>
        <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          {t("payment.title")}
        </div>
        <div className="mt-1 text-sm text-muted-foreground">
          {pendingPaymentSelection
            ? t(
                "bookFlow.paymentDeferred",
                "Your booking was created. Payment details will load on the booking page.",
              )
            : t("payment.noneRecorded")}
        </div>
        {paymentMethodChooser}
      </Container>
    );
  }

  // Rows written after 20260714120000 always carry their own snapshot. Older
  // rows fall back to whatever the matching method currently looks like.
  const resolvedMethodType: string | null =
    p.payment_method_type ?? legacyFallback?.method_type ?? null;
  const resolvedIsOnline = resolvedMethodType === "online";
  const methodNameEn = p.payment_method_name_en ?? legacyFallback?.name_en ?? t("bookFlow.payCash");
  const methodNameAr = p.payment_method_name_ar ?? legacyFallback?.name_ar ?? methodNameEn;
  // D4: the wallet may have paid all or part: one shared label with the app.
  const nameEn = paidMethodLabel(methodNameEn, p.metadata, t, "en");
  const nameAr = paidMethodLabel(methodNameAr, p.metadata, t, "ar");
  const instructions = (() => {
    const snapshot = p.payment_method_snapshot as {
      instructions_en?: string | null;
      instructions_ar?: string | null;
    } | null;
    if (snapshot?.instructions_en) {
      return lang === "ar" ? snapshot.instructions_ar : snapshot.instructions_en;
    }
    return lang === "ar" ? legacyFallback?.instructions_ar : legacyFallback?.instructions_en;
  })();
  const publicConfig: Record<string, unknown> =
    ((p.payment_method_snapshot as Record<string, unknown> | null)?.public_config as Record<
      string,
      unknown
    >) ??
    legacyFallback?.public_config ??
    {};
  const receiverHandle = typeof publicConfig.handle === "string" ? publicConfig.handle : null;
  const receiverNote = typeof publicConfig.note === "string" ? publicConfig.note : null;
  // Payments made before the link existed fall back to the method's current settings.
  // Only InstaPay gets the "Open InstaPay" button.
  const payLink =
    p.method !== "instapay"
      ? ""
      : instapayConfig(publicConfig).payLink ||
        instapayConfig((activeMethodsQ.data ?? []).find((m) => m.code === p.method)?.public_config)
          .payLink;

  const isCash = resolvedMethodType === "cash";
  const isManualTransfer = resolvedMethodType === "manual_transfer";
  const canConfirm = viewer === "admin" || viewer === "provider";
  // Paid (card captured, or InstaPay receipt sent) but the booking was cancelled: Famy sends it back.
  const refundInput = {
    paymentStatus: p.status,
    methodType: resolvedMethodType,
    proofPath: p.proof_path,
    metadata: (p.metadata ?? null) as Record<string, unknown> | null,
    bookingStatus,
  };
  const heldForAdminReview = moneyHeldPendingAdminReview(refundInput);
  const refundOnTheWay = refundOwed(refundInput);
  const transferUnconfirmed = transferAwaitingConfirmation(refundInput);
  const refundInWallet = refundedToWallet(refundInput);
  const captureAllowed = bookingStatus === "completed";
  const collectCash = cashToCollect(
    { methodType: resolvedMethodType, paymentStatus: p.status, paymentAmount: p.amount },
    bookingStatus,
  );
  const canUpload =
    viewer === "customer" &&
    payNow &&
    isManualTransfer &&
    p.status === "pending_review" &&
    !transferUnconfirmed;
  const canPayOnline =
    viewer === "customer" && payNow && resolvedIsOnline && p.status === "pending";
  const walletView = checkoutWalletSplit({
    canPay: canPayOnline,
    methodType: resolvedMethodType,
    paymentStatus: p.status,
    metadata: p.metadata,
    total: p.amount ?? authoritativePriceTotal,
    available: walletQ.data?.available_amount,
    balanceFetching: walletQ.isFetching,
    balanceOk: walletQ.isSuccess,
  });
  const walletLine = walletSplitLine(walletView, (n) => formatEGP(n));
  const completedKey = viewer === "customer" ? completedPaymentKey(bookingStatus, p) : null;

  const onStartPaymob = async () => {
    setPaymobStarting(true);
    const result = await redirectToPaymobCheckout(bookingId, p.id);
    if (!result.ok) {
      setPaymobStarting(false);
      toast.error(result.message || t("payment.paymobStartFailed"));
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error(t("payment.fileTooLarge"));
      return;
    }
    try {
      await upload.mutateAsync({ paymentId: p.id, bookingId, file });
      toast.success(t("payment.receiptUploaded"));
    } catch (e: any) {
      toast.error(t("payment.uploadFailed"));
    }
  };

  const openProof = async () => {
    if (!p.proof_path) return;
    try {
      const url = await getSignedProofUrl(p.proof_path);
      window.open(url, "_blank");
    } catch (e: any) {
      toast.error(t("payment.cannotOpenReceipt"));
    }
  };

  const onCapture = async () => {
    try {
      await capture.mutateAsync({ paymentId: p.id, bookingId });
      toast.success(t("payment.markedReceived"));
    } catch {
      toast.error(t("payment.actionFailed"));
    }
  };

  const onReject = async () => {
    try {
      await reject.mutateAsync({ paymentId: p.id, bookingId, reason: rejectReason || undefined });
      toast.success(t("payment.rejected"));
      setShowReject(false);
      setRejectReason("");
    } catch {
      toast.error(t("payment.actionFailed"));
    }
  };

  const copyHandle = async () => {
    if (!receiverHandle) return;
    try {
      await navigator.clipboard.writeText(receiverHandle);
      toast.success(t("payment.handleCopied"));
    } catch {
      toast.error(t("payment.copyFailed"));
    }
  };

  return (
    <Container className={embedded ? "space-y-2" : "space-y-3 p-4"}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-brand/8 text-brand-text">
            {isCash ? (
              <Banknote className="h-4 w-4" />
            ) : (
              <Wallet className="h-4 w-4" aria-label={nameEn} />
            )}
          </div>
          <div>
            <div className="text-sm font-extrabold">{lang === "ar" ? nameAr : nameEn}</div>
            {!embedded && (
              <div className="text-pro-12 text-muted-foreground">
                {formatEGP(Number(p.amount ?? 0))}
              </div>
            )}
          </div>
        </div>
        <Badge tone={statusTone(p.status)}>{paymentStatusText(p.status, t)}</Badge>
      </div>
      {completedKey && (
        <p
          className={`text-sm font-bold ${completedKey === "payment.confirmed" ? "text-brand-text" : "text-muted-foreground"}`}
          data-testid="payment-completed-state"
        >
          {t(completedKey)}
        </p>
      )}

      {viewer === "provider" && collectCash != null && (
        <div className="rounded-2xl bg-surface-2 px-3 py-2" data-testid="cash-to-collect">
          <div className="flex items-center justify-between gap-2">
            <span className="text-pro-13 font-bold">{t("payment.cashToCollect")}</span>
            <span className="whitespace-nowrap text-pro-16 font-extrabold">{formatEGP(collectCash)}</span>
          </div>
          <p className="mt-1 text-pro-12 text-muted-foreground">{t("payment.cashToCollectHint")}</p>
        </div>
      )}
      {viewer === "customer" && (isCash || isManualTransfer) && p.status !== "captured" && (
        <p className="text-xs text-muted-foreground">
          {t(paymentPresentation(resolvedMethodType).next)}
        </p>
      )}
      {/* Customer online checkout (Paymob) */}
      {canPayOnline && (
        <div className="space-y-3 rounded-2xl bg-surface-2 p-3">
          <p className="text-pro-12 text-muted-foreground">
            {paymobReturn && p.status === "pending"
              ? t("payment.paymobConfirming")
              : t("payment.paymobInstructions")}
          </p>
          {walletLine && (
            <p
              className={`text-sm ${walletView.kind === "split" ? "font-bold" : "text-muted-foreground"}`}
              data-testid="payment-wallet-split"
            >
              {t(walletLine.key, walletLine.params)}
            </p>
          )}
          <button
            type="button"
            onClick={onStartPaymob}
            disabled={paymobStarting}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-brand text-sm font-extrabold text-brand-foreground active:scale-[0.98] disabled:opacity-50"
          >
            {paymobStarting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            )}
            {paymobStarting
              ? t("payment.paymobStarting")
              : t(checkoutButtonKey(walletView, "payment.paymobContinue"))}
          </button>
        </div>
      )}

      {viewer === "customer" && transferUnconfirmed && (
        <p className="rounded-2xl bg-surface-2 px-3 py-2 text-xs font-semibold" data-testid="transfer-unconfirmed">
          {t("payment.cancelledTransferUnderReview")}
        </p>
      )}
      {viewer === "customer" && heldForAdminReview && (
        <p className="rounded-2xl bg-surface-2 p-3 text-sm font-semibold">
          {t("payment.heldForAdminReview")}
        </p>
      )}
      {viewer === "customer" && refundOnTheWay && (
        <p className="rounded-2xl bg-surface-2 p-3 text-sm font-semibold">
          {t("payment.refundOnTheWay")}
        </p>
      )}
      {viewer === "customer" && refundInWallet && (
        <p className="rounded-2xl bg-surface-2 p-3 text-sm font-semibold">
          {t("payment.refundedToWallet")}
        </p>
      )}

      {/* Customer manual-transfer instructions + upload */}
      {viewer === "customer" &&
        isManualTransfer &&
        p.status === "pending_review" &&
        !p.proof_path && (
          <div className="space-y-3 rounded-2xl bg-surface-2 p-3">
            <div className="text-pro-12 font-bold uppercase tracking-wider text-muted-foreground">
              {t("payment.transferTo")}
            </div>
            {payLink ? (
              <a
                href={payLink}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-extrabold text-brand-foreground active:scale-[0.98]"
              >
                {t("payment.openInstapay")}
              </a>
            ) : null}
            {receiverHandle ? (
              <>
                <button
                  onClick={copyHandle}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-surface p-3 text-start active:scale-[0.99]"
                  aria-label={t("payment.copyHandle")}
                >
                  <div className="min-w-0">
                    <div className="text-xs text-muted-foreground">
                      {lang === "ar" ? nameAr : nameEn}
                    </div>
                    <div className="truncate text-sm font-extrabold text-brand-text" dir="ltr">
                      {receiverHandle}
                    </div>
                  </div>
                  <Copy className="h-4 w-4 text-muted-foreground" />
                </button>
                {(receiverNote || instructions) && (
                  <p className="text-pro-12 text-muted-foreground">
                    {receiverNote || instructions}
                  </p>
                )}
              </>
            ) : (
              <p className="text-pro-12 text-muted-foreground">
                {t("payment.handleNotConfigured")}
              </p>
            )}
            <label className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand/30 bg-brand/5 text-sm font-extrabold text-brand-text active:scale-[0.98]">
              <Upload className="h-4 w-4" />{" "}
              {upload.isPending ? t("payment.uploading") : t("payment.uploadReceipt")}
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={onFile}
                disabled={upload.isPending}
                className="hidden"
              />
            </label>
          </div>
        )}

      {/* Proof uploaded — awaiting review */}
      {isManualTransfer && p.proof_path && p.status === "pending_review" && !refundOnTheWay && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 p-3">
          <div className="flex items-center gap-2 text-xs">
            <ShieldCheck className="h-4 w-4 text-success" />
            <span className="font-semibold">{t("payment.awaitingReview")}</span>
          </div>
          <button
            onClick={openProof}
            className="grid h-9 w-9 place-items-center rounded-xl bg-surface"
            aria-label={t("payment.viewReceipt")}
          >
            <Eye className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Rejected — show reason + retry for customer */}
      {p.status === "rejected" && (
        <div className="rounded-2xl bg-brand/8 p-3">
          <div className="text-xs font-extrabold text-brand-text">{t("payment.rejectedTitle")}</div>
          {p.rejection_reason && (
            <p className="mt-1 text-pro-12 text-muted-foreground">{p.rejection_reason}</p>
          )}
          {viewer === "customer" && (
            <p className="mt-1 text-pro-12 text-muted-foreground">{t("payment.rejectedRetry")}</p>
          )}
        </div>
      )}

      {p.status === "rejected" && viewer === "customer" ? paymentMethodChooser : null}

      {/* Provider/Admin actions */}
      {canConfirm &&
        !resolvedIsOnline &&
        (p.status === "pending" || p.status === "pending_review") && (
          <div className="space-y-2 border-t border-border pt-3">
            {p.proof_path && (
              <button
                onClick={openProof}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-surface-2 py-2 text-xs font-bold"
              >
                <Eye className="h-4 w-4" /> {t("payment.viewReceipt")}
              </button>
            )}
            <div className="flex gap-2">
              {captureAllowed ? (
                <button
                  onClick={onCapture}
                  disabled={capture.isPending}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-brand text-sm font-extrabold text-brand-foreground active:scale-[0.98] disabled:opacity-50"
                >
                  <Check className="h-4 w-4" /> {t("payment.markReceived")}
                </button>
              ) : (
                <div
                  className={
                    embedded
                      ? "text-pro-12 text-muted-foreground"
                      : "flex h-11 flex-1 items-center justify-center rounded-2xl bg-surface-2 px-3 text-center text-xs font-semibold text-muted-foreground"
                  }
                >
                  {t("payment.waitingForCompletion")}
                </div>
              )}
              {isManualTransfer && (
                <button
                  onClick={() => setShowReject(true)}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-brand text-sm font-extrabold text-brand-text active:scale-[0.98]"
                >
                  <X className="h-4 w-4" /> {t("payment.reject")}
                </button>
              )}
            </div>
          </div>
        )}

      {p.status === "captured" && (
        <div className="flex items-center gap-2 rounded-2xl bg-mint/30 px-3 py-2 text-xs">
          <Check className="h-4 w-4 text-success" />
          <span className="font-semibold">{t("payment.confirmed")}</span>
        </div>
      )}

      {/* Reject dialog */}
      {showReject && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 px-6"
          onClick={() => setShowReject(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-surface p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-base font-extrabold">{t("payment.rejectDialogTitle")}</div>
            <p className="mt-1 text-xs text-muted-foreground">{t("payment.rejectDialogBody")}</p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={t("payment.rejectReasonPlaceholder")}
              className="mt-3 w-full resize-none rounded-2xl border border-border bg-surface-2 p-3 text-sm outline-none"
            />
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setShowReject(false)}
                className="h-12 flex-1 rounded-2xl border border-border bg-surface text-sm font-bold"
              >
                {t("payment.cancel")}
              </button>
              <button
                onClick={onReject}
                disabled={reject.isPending}
                className="h-12 flex-1 rounded-full bg-brand text-sm font-extrabold text-brand-foreground disabled:opacity-50"
              >
                {t("payment.confirmReject")}
              </button>
            </div>
          </div>
        </div>
      )}
    </Container>
  );
}
