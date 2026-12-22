import { useEffect, useState, type MutableRefObject } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { adminMoneyErrorKey } from "@/lib/offers/adminMoneyErrors";
import {
  AdminBookingMoneyCard,
  AdminRefundToWalletDialog,
} from "@/components/admin/AdminBookingMoneyCard";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { useAdminCustomerWalletHistory } from "@/lib/db/admin-wallet-ops-queries";
import { useRecordHistoricCash, useRecordPaymentRefund } from "@/lib/db/admin-queries";
import {
  useAdminRecoverCardOverpay,
  useAdminResolvePaymobFlag,
} from "@/lib/db/admin-daily-ops-queries";
import { paymentSituation, type PaymentSituation } from "@/components/admin/paymentSituation";
import type { AdminTone } from "@/components/admin/statusTones";
import { getSignedProofUrl, useCapturePayment, useRejectPayment } from "@/lib/db/payment-queries";
import { useAdminRefundBreakdown } from "@/lib/db/debt-queries";
import { paymentStatusLabel } from "@/lib/settlement/moneyText";
import { canReviewTransfer } from "@/components/admin/operations";
import { formatEGP } from "@/lib/format";
import { MoneyConfirmSheet } from "./MoneyConfirmSheet";
import { moneyPrimaryButton, moneySecondaryButton } from "./moneyUi";

export type PaymentActionKind =
  | "proof"
  | "details"
  | "confirm"
  | "reject"
  | "walletRefund"
  | "manualRefund"
  | "cash"
  | "resolve"
  | "recover"
  | "waive";

/** Everything the list and the sheets need to know about one payment row. */
export function describePayment(p: any, cashRecorded: boolean) {
  const meta = (p.metadata ?? {}) as Record<string, unknown>;
  const situation = paymentSituation(p, cashRecorded);
  return {
    // The queue RPC returns customer_id and booking.customer, not a top-level
    // customer object (#784).
    customerId: (p.customer_id ?? p.booking?.customer?.id ?? p.customer?.id ?? null) as
      string | null,
    customerName: (p.booking?.customer?.full_name ?? null) as string | null,
    providerName: (p.booking?.provider?.profile?.full_name ?? null) as string | null,
    situation,
    isTransfer:
      p.payment_method_type === "manual_transfer" ||
      (!p.payment_method_type && p.method === "instapay"),
    // A receipt on a cancelled booking is a refund, not a review.
    reviewable: canReviewTransfer(p) && situation !== "refundDue",
    unmappedTx: Number(meta.paymob_transaction_id),
    // #598: money the customer got twice (card refund + wallet refund).
    overpayOutstanding: Number(meta.card_overpay_outstanding ?? 0),
  };
}

/** One colour rule on every admin page: pink means money is owed back. */
export function situationBadgeTone(s: PaymentSituation): AdminTone {
  switch (s) {
    case "refundDue":
      return "money-due";
    case "paymobNeedsAction":
    case "rejected":
    case "failed":
      return "problem";
    case "paid":
    case "cashRecorded":
    case "refunded":
    case "partiallyRefunded":
      return "ok";
    case "noPaymentDue":
      return "neutral";
    default:
      return "waiting";
  }
}

export function PaymentStatusPill({ payment: p, cashRecorded }: RowProps) {
  const { t } = useTranslation();
  const d = describePayment(p, cashRecorded);
  return (
    <div className="grid justify-items-end gap-1 md:justify-items-start">
      <AdminStatusBadge tone={situationBadgeTone(d.situation)}>
        {d.situation === "other"
          ? paymentStatusLabel(p.status, t)
          : t(`admin.paymentSituation.${d.situation}.label`)}
      </AdminStatusBadge>
      {d.reviewable && d.situation !== "transferToConfirm" && p.booking?.status !== "completed" ? (
        // #788: the server confirms a receipt only after the lesson; say so instead of a
        // faded button.
        <p className="text-[13px] text-muted-foreground">{t("adminOps.completedOnly")}</p>
      ) : null}
      {d.situation === "paymobNeedsAction" && d.overpayOutstanding > 0 ? (
        <p className="max-w-[16rem] text-[13px] font-bold text-destructive">
          {t("admin.paymentSituation.overpayOutstanding", {
            amount: formatEGP(d.overpayOutstanding),
          })}
        </p>
      ) : null}
    </div>
  );
}

type RowProps = { payment: any; cashRecorded: boolean };

/** The buttons of one row (table) or card (phone). They only open a sheet. */
export function PaymentRowActions({
  payment: p,
  cashRecorded,
  open,
}: RowProps & { open: (kind: PaymentActionKind) => void }) {
  const { t } = useTranslation();
  const d = describePayment(p, cashRecorded);
  const primary = (kind: PaymentActionKind, label: string, disabled = false) => (
    <button
      type="button"
      className={moneyPrimaryButton}
      disabled={disabled}
      onClick={() => open(kind)}
    >
      {label}
    </button>
  );
  const secondary = (kind: PaymentActionKind, label: string) => (
    <button type="button" className={moneySecondaryButton} onClick={() => open(kind)}>
      {label}
    </button>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {d.isTransfer && p.proof_path ? secondary("proof", t("adminMoney.actions.viewProof")) : null}
      {d.reviewable ? (
        <>
          {p.booking?.status === "completed" || d.situation === "transferToConfirm"
            ? primary("confirm", t("adminMoney.actions.confirmReceipt"), !p.proof_path)
            : null}
          {secondary("reject", t("adminMoney.actions.rejectReceipt"))}
        </>
      ) : d.situation === "refundDue" ? (
        <>
          {primary(
            "walletRefund",
            t("admin.paymentSituation.refundToWallet"),
            !p.booking_id || !d.customerId,
          )}
          {secondary("manualRefund", t("admin.paymentSituation.refundOutside"))}
        </>
      ) : d.situation === "cashUnconfirmed" ? (
        primary("cash", t("adminMoney.actions.recordCash"))
      ) : d.situation === "paymobNeedsAction" && d.overpayOutstanding > 0 ? (
        <>
          {primary("recover", t("admin.paymentSituation.overpayRecover"))}
          {secondary("waive", t("admin.paymentSituation.overpayWaive"))}
        </>
      ) : d.situation === "paymobNeedsAction" ? (
        primary("resolve", t("admin.paymentSituation.resolvePaymob"))
      ) : null}
      {p.booking_id && d.customerId ? secondary("details", t("adminMoney.show")) : null}
    </div>
  );
}

function SideDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/40" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-x-4 bottom-4 z-50 mx-auto max-h-[90dvh] w-auto max-w-lg overflow-y-auto rounded-[18px] bg-surface p-5 shadow-lg sm:inset-x-0 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2"
        >
          <div className="flex items-center justify-between gap-2">
            <DialogPrimitive.Title className="text-[17px] font-bold">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close
              className="focus-ring grid size-11 shrink-0 place-items-center rounded-full"
              aria-label={t("common.close")}
            >
              <X className="size-5" aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** The private receipt, through a short-lived signed URL. */
function ReceiptImage({ path }: { path: string }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    getSignedProofUrl(path)
      .then((signed) => {
        if (active) setUrl(signed);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [path, attempt]);
  if (failed) {
    return (
      <div className="mt-3">
        <AdminQueryError
          message={t("adminOps.proofError")}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      </div>
    );
  }
  if (!url) return <p className="mt-3 text-sm text-muted-foreground">{t("common.loading")}</p>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="mt-3 block">
      <img
        src={url}
        alt={t("adminOps.proof")}
        referrerPolicy="no-referrer"
        className="max-h-72 w-full rounded-xl object-contain"
        onError={() => {
          setUrl(null);
          setFailed(true);
        }}
      />
    </a>
  );
}

/** The one open sheet of the payments page. */
export function PaymentActionDialog({
  kind,
  payment: p,
  cashRecorded,
  recoverKeys,
  onClose,
}: RowProps & {
  kind: PaymentActionKind;
  /** One key per payment until it succeeds, so a retry never takes the money twice. */
  recoverKeys: MutableRefObject<Map<string, string>>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const d = describePayment(p, cashRecorded);
  const name = d.customerName || t("admin.paymentSituation.theCustomer");
  const amount = formatEGP(Number(p.amount ?? 0));
  const props = { payment: p, d, name, amount, onClose };
  switch (kind) {
    case "proof":
      return (
        <SideDialog title={t("adminOps.proof")} onClose={onClose}>
          <p className="mt-1 text-sm text-muted-foreground">
            {name} · {amount}
          </p>
          <ReceiptImage path={p.proof_path} />
        </SideDialog>
      );
    case "details":
      return (
        <SideDialog title={name} onClose={onClose}>
          <AdminBookingMoneyCard
            bookingId={p.booking_id}
            customerId={d.customerId!}
            customerName={d.customerName}
          />
        </SideDialog>
      );
    case "walletRefund":
      return (
        <AdminRefundToWalletDialog
          bookingId={p.booking_id}
          customerId={d.customerId!}
          customerName={d.customerName}
          onClose={onClose}
        />
      );
    case "confirm":
      return <ConfirmReceipt {...props} />;
    case "reject":
      return <RejectReceipt {...props} />;
    case "manualRefund":
      return <ManualRefund {...props} />;
    case "cash":
      return <RecordCash {...props} />;
    case "resolve":
      return <ResolvePaymob {...props} />;
    case "waive":
      return <WaiveOverpay {...props} />;
    case "recover":
      return <RecoverOverpay {...props} recoverKeys={recoverKeys} />;
  }
}

type SheetProps = {
  payment: any;
  d: ReturnType<typeof describePayment>;
  name: string;
  amount: string;
  onClose: () => void;
};

/** Saved toast and close, or the server's refusal in plain words. */
function useOutcome(onClose: () => void) {
  const { t } = useTranslation();
  return {
    onSuccess: () => {
      onClose();
      toast.success(t("adminOps.saved"));
    },
    onError: (error: unknown) =>
      toast.error(t(adminMoneyErrorKey((error as { message?: string } | null)?.message))),
  };
}

function ConfirmReceipt({ payment: p, d, name, amount, onClose }: SheetProps) {
  const { t } = useTranslation();
  const capture = useCapturePayment();
  const outcome = useOutcome(onClose);
  const transfer = d.situation === "transferToConfirm";
  return (
    <MoneyConfirmSheet
      title={t("adminOps.confirmTransferAmount", { amount, name })}
      name={name}
      amount={amount}
      result={t(
        transfer ? "adminMoney.results.confirmThenRefund" : "adminMoney.results.confirmReceipt",
      )}
      confirmLabel={t("adminMoney.actions.confirmReceipt")}
      busy={capture.isPending}
      disabled={(p.booking?.status !== "completed" && !transfer) || !p.proof_path}
      onCancel={onClose}
      onConfirm={() => capture.mutate({ paymentId: p.id, bookingId: p.booking_id }, outcome)}
    >
      {p.proof_path ? <ReceiptImage path={p.proof_path} /> : null}
    </MoneyConfirmSheet>
  );
}

function RejectReceipt({ payment: p, name, amount, onClose }: SheetProps) {
  const { t } = useTranslation();
  const reject = useRejectPayment();
  const outcome = useOutcome(onClose);
  return (
    <MoneyConfirmSheet
      title={t("adminMoney.actions.rejectReceipt")}
      name={name}
      amount={amount}
      result={t("adminOps.rejectHint")}
      confirmLabel={t("adminMoney.actions.rejectReceipt")}
      reasonLabel={t("adminReview.reason")}
      destructive
      busy={reject.isPending}
      onCancel={onClose}
      onConfirm={(reason) =>
        reject.mutate({ paymentId: p.id, bookingId: p.booking_id, reason }, outcome)
      }
    />
  );
}

function ManualRefund({ payment: p, d, name, onClose }: SheetProps) {
  const { t } = useTranslation();
  const recordRefund = useRecordPaymentRefund();
  const outcome = useOutcome(onClose);
  // The customer's cancellation fee (if any) stays with the provider, and earlier unpaid fees
  // the booking carried stay with Famy for theirs; only the rest is refunded.
  const refundFee = useAdminRefundBreakdown(p.id, true);
  const feeAmount = refundFee.data?.fee ?? 0;
  const carriedAmount = refundFee.data?.carried ?? 0;
  const ready = !refundFee.isLoading && !refundFee.isError;
  const refundAmount = refundFee.isLoading
    ? t("common.loading")
    : refundFee.isError
      ? "—"
      : formatEGP(refundFee.data?.refund ?? 0);
  return (
    <MoneyConfirmSheet
      title={t("admin.paymentSituation.refundOutside")}
      name={name}
      amount={refundAmount}
      result={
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
                  d.isTransfer
                    ? "admin.paymentSituation.recordRefundHintTransfer"
                    : "admin.paymentSituation.recordRefundHint",
                  { amount: refundAmount },
                ),
              ]
                .filter(Boolean)
                .join("، ")
      }
      confirmLabel={t("admin.paymentSituation.refundOutside")}
      reasonLabel={t("admin.paymentSituation.refundReference")}
      busy={recordRefund.isPending}
      disabled={!ready}
      onCancel={onClose}
      onConfirm={(reference) => recordRefund.mutate({ paymentId: p.id, reference }, outcome)}
    />
  );
}

function RecordCash({ payment: p, name, amount, onClose }: SheetProps) {
  const { t } = useTranslation();
  const recordCash = useRecordHistoricCash();
  const outcome = useOutcome(onClose);
  return (
    <MoneyConfirmSheet
      title={t("admin.paymentSituation.confirmCash")}
      name={name}
      amount={amount}
      result={t("admin.paymentSituation.confirmCashHint", { amount })}
      confirmLabel={t("adminMoney.actions.recordCash")}
      reasonLabel={t("adminReview.reason")}
      busy={recordCash.isPending}
      onCancel={onClose}
      onConfirm={(reason) => recordCash.mutate({ bookingId: p.booking_id, reason }, outcome)}
    />
  );
}

function ResolvePaymob({ payment: p, d, amount, onClose }: SheetProps) {
  const { t } = useTranslation();
  const resolvePaymob = useAdminResolvePaymobFlag();
  const outcome = useOutcome(onClose);
  return (
    <MoneyConfirmSheet
      title={t("admin.paymentSituation.resolvePaymob")}
      name={d.customerName || t("adminMoney.unlinkedPayment")}
      amount={amount}
      result={t("admin.paymentSituation.resolvePaymobHint")}
      confirmLabel={t("admin.paymentSituation.resolvePaymob")}
      reasonLabel={t("adminReview.reason")}
      busy={resolvePaymob.isPending}
      onCancel={onClose}
      onConfirm={(note) =>
        resolvePaymob.mutate(
          {
            paymentId: typeof p.id === "string" ? p.id : null,
            unmappedTransactionId:
              Number.isFinite(d.unmappedTx) && d.unmappedTx > 0 ? d.unmappedTx : null,
            note,
          },
          outcome,
        )
      }
    />
  );
}

function WaiveOverpay({ payment: p, d, name, onClose }: SheetProps) {
  const { t } = useTranslation();
  const resolvePaymob = useAdminResolvePaymobFlag();
  const outcome = useOutcome(onClose);
  const amount = formatEGP(d.overpayOutstanding);
  return (
    <MoneyConfirmSheet
      title={t("admin.paymentSituation.overpayWaive")}
      name={name}
      amount={amount}
      result={t("admin.paymentSituation.overpayWaiveHint", { amount })}
      confirmLabel={t("admin.paymentSituation.overpayWaive")}
      reasonLabel={t("adminReview.reason")}
      destructive
      busy={resolvePaymob.isPending}
      onCancel={onClose}
      onConfirm={(note) =>
        resolvePaymob.mutate(
          { paymentId: p.id, unmappedTransactionId: null, note, waiveOverpay: true },
          outcome,
        )
      }
    />
  );
}

/**
 * #763: taking back money refunded twice debits the customer's wallet, so it is
 * confirmed with the amount, the customer and the balance before and after.
 */
function RecoverOverpay({
  payment: p,
  d,
  name,
  onClose,
  recoverKeys,
}: SheetProps & { recoverKeys: MutableRefObject<Map<string, string>> }) {
  const { t } = useTranslation();
  const recoverOverpay = useAdminRecoverCardOverpay();
  const outcome = useOutcome(onClose);
  const wallet = useAdminCustomerWalletHistory(d.customerId ?? "", 0, 1);
  const balance = wallet.data?.balance;
  const due = d.overpayOutstanding;
  // The server takes at most what is in the wallet now; the rest stays open.
  const taken = balance == null ? due : Math.min(due, Math.max(balance, 0));
  const key = () => {
    let k = recoverKeys.current.get(p.id);
    if (!k) {
      k = crypto.randomUUID();
      recoverKeys.current.set(p.id, k);
    }
    return k;
  };
  return (
    <MoneyConfirmSheet
      title={t("admin.paymentSituation.overpayConfirmTitle", {
        amount: formatEGP(due),
        name,
      })}
      name={name}
      amount={formatEGP(due)}
      result={
        wallet.isLoading
          ? t("common.loading")
          : balance == null
            ? t("admin.paymentSituation.overpayConfirmNoBalance")
            : t("admin.paymentSituation.overpayConfirmBody", {
                balance: formatEGP(balance),
                after: formatEGP(balance - taken),
              })
      }
      // Name the amount that will really leave the wallet, when the balance is known.
      confirmLabel={t("adminMoney.actions.deductAmount", { amount: formatEGP(taken) })}
      destructive
      busy={recoverOverpay.isPending}
      onCancel={onClose}
      onConfirm={() =>
        recoverOverpay.mutate(
          { paymentId: p.id, idempotencyKey: key() },
          {
            onSuccess: (r) => {
              onClose();
              recoverKeys.current.delete(p.id);
              if (r.recovered > 0) {
                toast.success(
                  t("admin.paymentSituation.overpayRecovered", { amount: formatEGP(r.recovered) }),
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
            onError: outcome.onError,
          },
        )
      }
    />
  );
}
