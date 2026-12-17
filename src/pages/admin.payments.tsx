import { getRouteApi } from "@tanstack/react-router";
import { adminMoneyErrorKey } from "@/lib/offers/adminMoneyErrors";
import {
  AdminBookingMoneyCard,
  AdminRefundToWalletDialog,
} from "@/components/admin/AdminBookingMoneyCard";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { useAdminCustomerWalletHistory } from "@/lib/db/admin-wallet-ops-queries";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { paymentStatusLabel } from "@/lib/settlement/moneyText";
import { toast } from "sonner";
import {
  useAdminCashLedgerBookings,
  useAdminPaymentsList,
  useRecordHistoricCash,
  useRecordPaymentRefund,
} from "@/lib/db/admin-queries";
import {
  useAdminPaymentQueue,
  useAdminPaymentQueueCounts,
  useAdminRecoverCardOverpay,
  useAdminResolvePaymobFlag,
  type PaymentQueueTab,
} from "@/lib/db/admin-daily-ops-queries";
import {
  paymentSituation,
  situationTone,
  type SituationTone,
} from "@/components/admin/paymentSituation";
import { getSignedProofUrl, useCapturePayment, useRejectPayment } from "@/lib/db/payment-queries";
import { formatEGP } from "@/lib/format";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { useAdminRefundBreakdown } from "@/lib/db/debt-queries";
import { FeeDebtsPanel } from "@/components/admin/FeeDebtsPanel";
import { GuaranteeReviewPanel } from "@/components/admin/GuaranteeReviewPanel";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import {
  adminControl,
  adminScreen,
  bookingCode,
  canReviewTransfer,
  matchesBooking,
  operationDate,
  paymentStatuses,
} from "@/components/admin/operations";
import { isPreviewAdminRoute } from "@/lib/preview/constants";

import { type AdminPaymentsTab as PaymentsTab } from "./admin.payments.search";

const routeApi = getRouteApi("/admin/payments");

const TONE_CLASS: Record<SituationTone, string> = {
  action: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  waiting: "bg-muted text-muted-foreground",
  done: "bg-success/15 text-success",
  closed: "bg-muted text-muted-foreground",
  problem: "bg-destructive/10 text-destructive",
};

/**
 * #763: taking back money refunded twice debits the customer's wallet, so it is
 * confirmed with the amount, the customer and the balance before and after.
 */
function OverpayRecoverConfirm({
  customerId,
  customerName,
  amount,
  busy,
  onCancel,
  onConfirm,
}: {
  customerId: string | null;
  customerName: string | null;
  amount: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const wallet = useAdminCustomerWalletHistory(customerId ?? "", 0, 1);
  const balance = wallet.data?.balance;
  // The server takes at most what is in the wallet now; the rest stays open.
  const taken = balance == null ? amount : Math.min(amount, Math.max(balance, 0));
  return (
    <AdminConfirmModal
      open
      destructive
      title={t("admin.paymentSituation.overpayConfirmTitle", {
        amount: formatEGP(amount),
        name: customerName || t("admin.paymentSituation.theCustomer"),
      })}
      body={
        wallet.isLoading
          ? t("common.loading")
          : balance == null
            ? t("admin.paymentSituation.overpayConfirmNoBalance")
            : t("admin.paymentSituation.overpayConfirmBody", {
                balance: formatEGP(balance),
                after: formatEGP(balance - taken),
              })
      }
      confirmLabel={t("admin.paymentSituation.overpayConfirmButton")}
      cancelLabel={t("common.back")}
      busy={busy}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

function PaymentCard({ payment: p, cashRecorded }: { payment: any; cashRecorded: boolean }) {
  const { t, i18n } = useTranslation();
  const capture = useCapturePayment();
  const reject = useRejectPayment();
  const recordCash = useRecordHistoricCash();
  const recordRefund = useRecordPaymentRefund();
  const resolvePaymob = useAdminResolvePaymobFlag();
  const recoverOverpay = useAdminRecoverCardOverpay();
  const recoverKey = useRef(crypto.randomUUID());
  const [waiveSheet, setWaiveSheet] = useState(false);
  const [cashSheet, setCashSheet] = useState(false);
  const [refundSheet, setRefundSheet] = useState(false);
  const [resolveSheet, setResolveSheet] = useState(false);
  const [showMoney, setShowMoney] = useState(false);
  const [walletRefund, setWalletRefund] = useState(false);
  const [recoverConfirm, setRecoverConfirm] = useState(false);
  // The queue RPC returns customer_id and booking.customer, not a top-level
  // customer object (#784).
  const customerId: string | null =
    p.customer_id ?? p.booking?.customer?.id ?? p.customer?.id ?? null;
  const customerName: string | null = p.booking?.customer?.full_name ?? null;
  // The customer's cancellation fee (if any) stays with the provider, and earlier unpaid fees
  // the booking carried stay with Famy for theirs; only the rest is refunded.
  const refundFee = useAdminRefundBreakdown(p.id, refundSheet);
  const feeAmount = refundFee.data?.fee ?? 0;
  const carriedAmount = refundFee.data?.carried ?? 0;
  const situation = paymentSituation(p, cashRecorded);
  const isTransfer =
    p.payment_method_type === "manual_transfer" ||
    (!p.payment_method_type && p.method === "instapay");
  const [proof, setProof] = useState<string | null>(null);
  const [proofBusy, setProofBusy] = useState(false);
  const [action, setAction] = useState<"confirm" | "reject" | null>(null);
  // A receipt on a cancelled booking is a refund, not a review.
  const reviewable = canReviewTransfer(p) && situation !== "refundDue";
  const unmappedTx = Number(
    (p.metadata as Record<string, unknown> | undefined)?.paymob_transaction_id,
  );
  const busy =
    capture.isPending ||
    reject.isPending ||
    recordCash.isPending ||
    recordRefund.isPending ||
    resolvePaymob.isPending ||
    recoverOverpay.isPending;
  // #598: money the customer got twice (card refund + wallet refund).
  const overpayOutstanding = Number(
    (p.metadata as Record<string, unknown> | undefined)?.card_overpay_outstanding ?? 0,
  );
  useEffect(() => {
    if (!p.proof_path || !reviewable) return;
    let active = true;
    setProofBusy(true);
    const request =
      isPreviewAdminRoute() && p.previewProofUrl
        ? Promise.resolve(p.previewProofUrl as string)
        : getSignedProofUrl(p.proof_path);
    request
      .then((url) => {
        if (active) setProof(url);
      })
      .catch(() => {
        if (active) toast.error(t("adminOps.proofError"));
      })
      .finally(() => {
        if (active) setProofBusy(false);
      });
    return () => {
      active = false;
    };
  }, [p.proof_path, p.previewProofUrl, reviewable, t]);
  const openProof = async () => {
    setProofBusy(true);
    try {
      setProof(
        isPreviewAdminRoute() && p.previewProofUrl
          ? p.previewProofUrl
          : await getSignedProofUrl(p.proof_path),
      );
    } catch {
      toast.error(t("adminOps.proofError"));
    } finally {
      setProofBusy(false);
    }
  };
  const success = () => {
    setAction(null);
    toast.success(t("adminOps.saved"));
  };
  const failure = (error?: unknown) =>
    toast.error(t(adminMoneyErrorKey((error as { message?: string } | null)?.message)));
  return (
    <li className="min-w-0 space-y-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-lg">{formatEGP(Number(p.amount ?? 0))}</strong>
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${TONE_CLASS[situationTone(situation)]}`}
        >
          {situation === "other"
            ? paymentStatusLabel(p.status, t)
            : t(`admin.paymentSituation.${situation}.label`)}
        </span>
      </div>
      {situation !== "other" ? (
        <p className="text-sm">{t(`admin.paymentSituation.${situation}.note`)}</p>
      ) : null}
      <p className="font-semibold">
        {p.booking?.customer?.full_name || "—"} → {p.booking?.provider?.profile?.full_name || "—"}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(`adminOps.methods.${p.method}`, {
          defaultValue: i18n.language.startsWith("ar")
            ? p.payment_method_name_ar || t("adminOps.unknown")
            : p.payment_method_name_en || t("adminOps.unknown"),
        })}{" "}
        · {operationDate(p.created_at, i18n.language)}
      </p>
      <Link
        className={`${adminControl} inline-flex items-center gap-2`}
        to="/admin/bookings"
        search={{ booking: p.booking_id }}
      >
        {t("adminOps.booking")} <bdi dir="ltr">{bookingCode(p.booking_id)}</bdi>
      </Link>
      {isTransfer && p.proof_path ? (
        <div>
          <button className={adminControl} disabled={proofBusy} onClick={openProof}>
            {t("adminOps.proof")}
          </button>
          {proof && (
            <a href={proof} target="_blank" rel="noopener noreferrer" className="mt-3 block">
              <img
                src={proof}
                alt={t("adminOps.proof")}
                referrerPolicy="no-referrer"
                className="max-h-80 w-full rounded-xl object-contain"
                onError={() => {
                  setProof(null);
                  toast.error(t("adminOps.proofError"));
                }}
              />
            </a>
          )}
        </div>
      ) : null}
      {reviewable ? (
        <div className="space-y-2">
          {situation === "transferToConfirm" ? (
            <p className="text-sm font-semibold">{t("adminOps.transferToConfirmHint")}</p>
          ) : p.booking?.status !== "completed" ? (
            // #788: the server confirms a receipt only after the lesson; say so on
            // the button area instead of a faded button.
            <p className="text-sm font-semibold">{t("adminOps.completedOnly")}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {p.booking?.status === "completed" || situation === "transferToConfirm" ? (
              <button
                className={`${adminControl} bg-brand text-brand-foreground`}
                disabled={busy || !p.proof_path}
                onClick={() => setAction("confirm")}
              >
                {t("adminOps.confirmTransfer")}
              </button>
            ) : null}
            <button className={adminControl} disabled={busy} onClick={() => setAction("reject")}>
              {t("adminOps.rejectReason")}
            </button>
          </div>
        </div>
      ) : situation === "refundDue" ? (
        <div className="flex flex-wrap gap-2">
          <button
            className={`${adminControl} bg-brand text-brand-foreground`}
            disabled={busy || !p.booking_id || !customerId}
            onClick={() => setWalletRefund(true)}
          >
            {t("admin.paymentSituation.refundToWallet")}
          </button>
          <button className={adminControl} disabled={busy} onClick={() => setRefundSheet(true)}>
            {t("admin.paymentSituation.refundOutside")}
          </button>
        </div>
      ) : situation === "cashUnconfirmed" ? (
        <button
          className={`${adminControl} bg-brand text-brand-foreground`}
          disabled={busy}
          onClick={() => setCashSheet(true)}
        >
          {t("admin.paymentSituation.confirmCash")}
        </button>
      ) : situation === "paymobNeedsAction" && overpayOutstanding > 0 ? (
        <div className="grid gap-2">
          <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-bold text-destructive">
            {t("admin.paymentSituation.overpayOutstanding", {
              amount: formatEGP(overpayOutstanding),
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className={`${adminControl} bg-brand text-brand-foreground`}
              disabled={busy}
              onClick={() => setRecoverConfirm(true)}
            >
              {t("admin.paymentSituation.overpayRecover")}
            </button>
            <button className={adminControl} disabled={busy} onClick={() => setWaiveSheet(true)}>
              {t("admin.paymentSituation.overpayWaive")}
            </button>
          </div>
        </div>
      ) : situation === "paymobNeedsAction" ? (
        <button
          className={`${adminControl} bg-brand text-brand-foreground`}
          disabled={busy}
          onClick={() => setResolveSheet(true)}
        >
          {t("admin.paymentSituation.resolvePaymob")}
        </button>
      ) : null}
      {recoverConfirm ? (
        <OverpayRecoverConfirm
          customerId={customerId}
          customerName={customerName}
          amount={overpayOutstanding}
          busy={busy}
          onCancel={() => setRecoverConfirm(false)}
          onConfirm={() =>
            recoverOverpay.mutate(
              { paymentId: p.id, idempotencyKey: recoverKey.current },
              {
                onSuccess: (r) => {
                  setRecoverConfirm(false);
                  recoverKey.current = crypto.randomUUID();
                  if (r.recovered > 0) {
                    toast.success(
                      t("admin.paymentSituation.overpayRecovered", {
                        amount: formatEGP(r.recovered),
                      }),
                    );
                  }
                  if (r.outstanding > 0) {
                    toast.message(
                      r.recovered > 0
                        ? t("admin.paymentSituation.overpayStillLeft", {
                            amount: formatEGP(r.outstanding),
                          })
                        : t("admin.paymentSituation.overpayNothing"),
                    );
                  }
                },
                onError: failure,
              },
            )
          }
        />
      ) : null}
      {walletRefund && p.booking_id && customerId ? (
        <AdminRefundToWalletDialog
          bookingId={p.booking_id}
          customerId={customerId}
          customerName={customerName}
          onClose={() => setWalletRefund(false)}
        />
      ) : null}
      {p.booking_id && customerId ? (
        <div>
          <button
            type="button"
            className="focus-ring text-xs font-semibold text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => setShowMoney((v) => !v)}
          >
            {showMoney ? t("adminMoney.hide") : t("adminMoney.show")}
          </button>
          {showMoney ? (
            <AdminBookingMoneyCard bookingId={p.booking_id} customerId={customerId} />
          ) : null}
        </div>
      ) : null}
      {resolveSheet && (
        <AdminReasonSheet
          title={t("admin.paymentSituation.resolvePaymob")}
          description={t("admin.paymentSituation.resolvePaymobHint")}
          busy={busy}
          onClose={() => setResolveSheet(false)}
          onConfirm={(note) =>
            resolvePaymob.mutate(
              {
                paymentId: typeof p.id === "string" ? p.id : null,
                unmappedTransactionId:
                  Number.isFinite(unmappedTx) && unmappedTx > 0 ? unmappedTx : null,
                note,
              },
              {
                onSuccess: () => {
                  setResolveSheet(false);
                  toast.success(t("adminOps.saved"));
                },
                onError: failure,
              },
            )
          }
        />
      )}
      {waiveSheet && (
        <AdminReasonSheet
          title={t("admin.paymentSituation.overpayWaive")}
          description={t("admin.paymentSituation.overpayWaiveHint", {
            amount: formatEGP(overpayOutstanding),
          })}
          busy={busy}
          onClose={() => setWaiveSheet(false)}
          onConfirm={(note) =>
            resolvePaymob.mutate(
              { paymentId: p.id, unmappedTransactionId: null, note, waiveOverpay: true },
              {
                onSuccess: () => {
                  setWaiveSheet(false);
                  toast.success(t("adminOps.saved"));
                },
                onError: failure,
              },
            )
          }
        />
      )}
      {refundSheet && (
        <AdminReasonSheet
          title={t("admin.paymentSituation.refundOutside")}
          description={
            refundFee.isLoading
              ? t("common.loading")
              : refundFee.isError
                ? t("admin.paymentSituation.refundFeeError")
                : [
                    t("admin.paymentSituation.refundOutsideNote"),
                    feeAmount > 0
                      ? t("admin.paymentSituation.refundFeeNote", { fee: formatEGP(feeAmount) })
                      : "",
                    carriedAmount > 0
                      ? t("admin.paymentSituation.refundCarriedNote", {
                          amount: formatEGP(carriedAmount),
                        })
                      : "",
                    t(
                      isTransfer
                        ? "admin.paymentSituation.recordRefundHintTransfer"
                        : "admin.paymentSituation.recordRefundHint",
                      { amount: formatEGP(refundFee.data?.refund ?? 0) },
                    ),
                  ]
                    .filter(Boolean)
                    .join("، ")
          }
          fieldLabel={t("admin.paymentSituation.refundReference")}
          busy={busy || refundFee.isLoading || refundFee.isError}
          onClose={() => setRefundSheet(false)}
          onConfirm={(reference) =>
            recordRefund.mutate(
              { paymentId: p.id, reference },
              {
                onSuccess: () => {
                  setRefundSheet(false);
                  toast.success(t("adminOps.saved"));
                },
                onError: failure,
              },
            )
          }
        />
      )}
      {cashSheet && (
        <AdminReasonSheet
          title={t("admin.paymentSituation.confirmCash")}
          description={t("admin.paymentSituation.confirmCashHint", {
            amount: formatEGP(Number(p.amount ?? 0)),
          })}
          busy={busy}
          onClose={() => setCashSheet(false)}
          onConfirm={(reason) =>
            recordCash.mutate(
              { bookingId: p.booking_id, reason },
              {
                onSuccess: () => {
                  setCashSheet(false);
                  toast.success(t("adminOps.saved"));
                },
                onError: failure,
              },
            )
          }
        />
      )}
      {action === "confirm" && reviewable && (
        <div
          role="group"
          aria-label={t("adminOps.confirmQuestion")}
          className="space-y-2 rounded-xl bg-muted p-3"
        >
          <p className="font-bold">
            {t("adminOps.confirmTransferAmount", {
              amount: formatEGP(Number(p.amount ?? 0)),
              name: customerName || t("admin.paymentSituation.theCustomer"),
            })}
          </p>
          <p className="text-xs">{t("adminOps.confirmHint")}</p>
          <div className="flex gap-2">
            <button
              className={adminControl}
              disabled={
                busy ||
                (p.booking?.status !== "completed" && situation !== "transferToConfirm") ||
                !p.proof_path
              }
              onClick={() =>
                capture.mutate(
                  { paymentId: p.id, bookingId: p.booking_id },
                  { onSuccess: success, onError: failure },
                )
              }
            >
              {t("common.confirm")}
            </button>
            <button className={adminControl} disabled={busy} onClick={() => setAction(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}
      {action === "reject" && reviewable && (
        <AdminReasonSheet
          title={t("adminOps.rejectReason")}
          description={t("adminOps.rejectHint")}
          busy={busy}
          onClose={() => setAction(null)}
          onConfirm={(reason) =>
            reject.mutate(
              { paymentId: p.id, bookingId: p.booking_id, reason },
              { onSuccess: success, onError: failure },
            )
          }
        />
      )}
    </li>
  );
}
const PAYMENT_TABS: {
  key: PaymentsTab;
  labelKey: string;
  countKey?:
    | "needs_action"
    | "refunds_due"
    | "receipts_ready"
    | "receipts_waiting"
    | "cash_to_confirm"
    | "paymob"
    | "fee_payments";
}[] = [
  { key: "needs_action", labelKey: "admin.paymentsQueue.needsAction", countKey: "needs_action" },
  { key: "refunds_due", labelKey: "admin.paymentsQueue.refunds", countKey: "refunds_due" },
  { key: "receipts_ready", labelKey: "admin.paymentsQueue.receipts", countKey: "receipts_ready" },
  {
    key: "receipts_waiting",
    labelKey: "admin.paymentsQueue.receiptsWaiting",
    countKey: "receipts_waiting",
  },
  { key: "cash_to_confirm", labelKey: "admin.paymentsQueue.cash", countKey: "cash_to_confirm" },
  { key: "paymob", labelKey: "admin.paymentsQueue.paymob", countKey: "paymob" },
  { key: "fee_payments", labelKey: "admin.paymentsQueue.fees", countKey: "fee_payments" },
  { key: "guarantee", labelKey: "admin.paymentsQueue.guarantee" },
  { key: "all", labelKey: "admin.paymentsQueue.all" },
];

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export function AdminPayments({ search }: { search: { tab?: PaymentsTab; status?: string } }) {
  const { t } = useTranslation();
  const tab = search.tab ?? "needs_action";
  const [page, setPage] = useState(0);
  const [allPage, setAllPage] = useState(0);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query, 300);
  const [allStatus, setAllStatus] = useState(search.status ?? "");
  const counts = useAdminPaymentQueueCounts();
  const queueTab: PaymentQueueTab | null =
    tab === "needs_action" ||
    tab === "refunds_due" ||
    tab === "receipts_ready" ||
    tab === "receipts_waiting" ||
    tab === "cash_to_confirm" ||
    tab === "paymob"
      ? tab
      : null;
  const queue = useAdminPaymentQueue(
    queueTab ?? "needs_action",
    page,
    debouncedQuery,
    50,
    queueTab != null,
  );
  useEffect(() => {
    setPage(0);
    setAllPage(0);
  }, [debouncedQuery, tab, allStatus]);
  const allQ = useAdminPaymentsList(debouncedQuery, allStatus, allPage);
  const paymentRows =
    tab === "all"
      ? (allQ.data?.items ?? [])
      : tab === "fee_payments" || tab === "guarantee"
        ? []
        : (queue.data?.items ?? []);
  const cashLedger = useAdminCashLedgerBookings(
    paymentRows
      .filter((p: any) => p.booking?.status === "completed" && p.status !== "captured")
      .map((p: any) => p.booking_id),
  );
  const recorded = cashLedger.data ?? new Set<string>();
  // #785: the same number as the home card and the sidebar badge.
  const needsTotal = counts.data?.decisions_total ?? counts.data?.needs_action ?? 0;
  const feePayments = counts.data?.fee_payments ?? 0;
  const ownPanel = tab === "fee_payments" || tab === "guarantee";
  const loading = tab === "all" ? allQ.isLoading : ownPanel ? counts.isLoading : queue.isLoading;
  const error = tab === "all" ? allQ.isError : ownPanel ? counts.isError : queue.isError;
  // The cards on screen are not yet the results for what the admin typed or picked.
  const stale =
    query !== debouncedQuery ||
    (tab === "all" ? allQ.isPlaceholderData : !ownPanel && queue.isPlaceholderData);
  const refetch =
    tab === "all"
      ? () => allQ.refetch()
      : ownPanel
        ? () => counts.refetch()
        : () => queue.refetch();

  return (
    <div className={adminScreen}>
      {needsTotal > 0 ? (
        <p className="rounded-xl bg-amber-500/15 px-3 py-2 text-sm font-bold text-amber-800 dark:text-amber-200">
          {t("admin.paymentSituation.needsAction", { count: needsTotal })}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {PAYMENT_TABS.map(({ key, labelKey, countKey }) => {
          const n = countKey && counts.data ? Number(counts.data[countKey] ?? 0) : 0;
          return (
            <Link
              key={key}
              to="/admin/payments"
              search={{ tab: key }}
              className={`${adminControl} ${tab === key ? "bg-brand text-brand-foreground" : ""}`}
            >
              {t(labelKey)}
              {n > 0 ? ` (${n.toLocaleString("en-US")})` : ""}
            </Link>
          );
        })}
      </div>
      {tab === "needs_action" && feePayments > 0 ? (
        <Link
          to="/admin/payments"
          search={{ tab: "fee_payments" }}
          className="block rounded-xl border border-border bg-surface px-3 py-2 text-sm font-bold text-brand hover:underline"
        >
          {t("admin.paymentsQueue.feePaymentsWaiting", { count: feePayments })}
        </Link>
      ) : null}
      {tab === "fee_payments" ? (
        <FeeDebtsPanel />
      ) : tab === "guarantee" ? (
        <GuaranteeReviewPanel />
      ) : tab === "all" ? (
        <>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("adminOps.search")}
            aria-label={t("adminOps.search")}
            className="min-h-11 w-full rounded-xl border bg-surface px-3 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            {["", ...paymentStatuses].map((s) => (
              <button
                key={s}
                type="button"
                className={`${adminControl} ${allStatus === s ? "bg-brand text-brand-foreground" : ""}`}
                onClick={() => setAllStatus(s)}
              >
                {s ? paymentStatusLabel(s, t) : t("adminOps.allPayments")}
              </button>
            ))}
          </div>
        </>
      ) : (
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("adminOps.search")}
          aria-label={t("adminOps.search")}
          className="min-h-11 w-full rounded-xl border bg-surface px-3 text-sm"
        />
      )}
      {loading ? (
        <p>{t("adminOps.loading")}</p>
      ) : error ? (
        <AdminQueryError message={t("adminOps.loadError")} onRetry={refetch} />
      ) : ownPanel ? null : !paymentRows.length ? (
        <p>{t("admin.payments.noResults")}</p>
      ) : (
        <>
          <ul
            aria-busy={stale}
            className={`grid gap-4 lg:grid-cols-2 transition-opacity ${stale ? "opacity-60" : ""}`}
          >
            {paymentRows.map((p: any) => (
              <PaymentCard key={p.id} payment={p} cashRecorded={recorded.has(p.booking_id)} />
            ))}
          </ul>
          {(() => {
            const isAll = tab === "all";
            const total = (isAll ? allQ.data?.total : queue.data?.total) ?? 0;
            const current = isAll ? allPage : page;
            const setCurrent = isAll ? setAllPage : setPage;
            if (total <= 50) return null;
            return (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={adminControl}
                  disabled={current === 0}
                  onClick={() => setCurrent((p) => Math.max(0, p - 1))}
                >
                  {t("admin.auditLog.prev")}
                </button>
                <button
                  type="button"
                  className={adminControl}
                  disabled={(current + 1) * 50 >= total}
                  onClick={() => setCurrent((p) => p + 1)}
                >
                  {t("admin.auditLog.next")}
                </button>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
}
export function AdminPaymentsRoute() {
  return <AdminPayments search={routeApi.useSearch()} />;
}
