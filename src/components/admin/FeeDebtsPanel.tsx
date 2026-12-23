import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { formatEGP } from "@/lib/utils";
import { useAdminDebtActions, useAdminFeeDebts } from "@/lib/db/debt-queries";
import { MoneyConfirmSheet } from "@/components/admin/money/MoneyConfirmSheet";
import {
  moneyCard,
  moneyPrimaryButton,
  moneySecondaryButton,
} from "@/components/admin/money/moneyUi";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { adminDate } from "@/components/admin/adminPresentation";
import { bookingCode } from "@/components/admin/operations";
import { useLang } from "@/components/famio/LanguageToggle";
import { getSignedProofUrl } from "@/lib/db/payment-queries";

/**
 * Unpaid cancellation fees owed by customers (cash bookings). They are added to the
 * customer's next booking; InstaPay receipts for paying them on their own wait here for
 * confirmation; free debts can be waived. Shows a short line while loading or when there is nothing.
 */
export function FeeDebtsPanel() {
  const { t } = useTranslation();
  const lang = useLang();
  const q = useAdminFeeDebts();
  const { review, waive, refundOverpayment } = useAdminDebtActions();
  const [sheet, setSheet] = useState<{
    kind: "reject" | "waive" | "refund";
    id: string;
    name: string;
    amount: number;
  } | null>(null);
  // #764: approving clears what the customer owes, so it needs the receipt seen
  // first and a confirm that names the amount and the customer.
  const [approve, setApprove] = useState<{ id: string; amount: number; name: string } | null>(null);
  const [openedReceipts, setOpenedReceipts] = useState<ReadonlySet<string>>(new Set());
  const busy = review.isPending || waive.isPending || refundOverpayment.isPending;
  const openReceipt = async (id: string, path: string) => {
    // Open the tab synchronously so pop-up blockers allow it, then load the link.
    const tab = window.open("", "_blank");
    try {
      const url = await getSignedProofUrl(path);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
      setOpenedReceipts((prev) => new Set(prev).add(id));
    } catch {
      tab?.close();
      toast.error(t("admin.feeDebts.receiptError"));
    }
  };

  if (q.isError)
    return <AdminQueryError message={t("admin.feeDebts.loadError")} onRetry={() => q.refetch()} />;
  // isPending, not isLoading: a query that has no data yet but is not fetching
  // (paused offline, or waiting to retry) is still loading, never "nothing to show".
  const data = q.data;
  if (q.isPending || !data)
    return (
      <p role="status" data-testid="fee-debts-loading" className="text-sm text-muted-foreground">
        {t("adminOps.loading")}
      </p>
    );
  if (data.settlements.length === 0 && data.debts.length === 0 && data.overpaid.length === 0)
    return <p className="text-sm text-muted-foreground">{t("admin.feeDebts.empty")}</p>;

  const fail = () => toast.error(t("admin.feeDebts.failed"));
  const ok = () => {
    setSheet(null);
    setApprove(null);
    toast.success(t("adminOps.saved"));
  };

  const listClass = "divide-y divide-border/50 text-sm";

  return (
    <section className={`space-y-4 ${moneyCard}`}>
      <h2 className="text-[17px] font-bold">{t("admin.feeDebts.title")}</h2>

      {data.settlements.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-[15px] font-bold">{t("admin.feeDebts.toReview")}</h3>
          <ul className={listClass}>
            {data.settlements.map((s) => (
              <li key={s.id} data-testid="admin-fee-row" className="space-y-2 py-3">
                <p className="font-bold">
                  {t("admin.feeDebts.instapayLine", {
                    name: s.customer_name || "—",
                    amount: formatEGP(s.amount),
                  })}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {adminDate(s.created_at, lang, false)}
                  {s.instapay_reference ? (
                    <>
                      {" · "}
                      {t("admin.feeDebts.reference")}{" "}
                      <bdi dir="ltr" className="font-bold text-foreground">
                        {s.instapay_reference}
                      </bdi>
                    </>
                  ) : null}
                </p>
                <div className="flex flex-wrap gap-2">
                  {s.proof_path ? (
                    <button
                      type="button"
                      className={moneySecondaryButton}
                      onClick={() => void openReceipt(s.id, s.proof_path!)}
                    >
                      {t("admin.feeDebts.viewReceipt")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy || (!!s.proof_path && !openedReceipts.has(s.id))}
                    aria-describedby={
                      s.proof_path && !openedReceipts.has(s.id) ? `fee-receipt-${s.id}` : undefined
                    }
                    className={moneyPrimaryButton}
                    onClick={() =>
                      setApprove({ id: s.id, amount: s.amount, name: s.customer_name || "—" })
                    }
                  >
                    {t("admin.feeDebts.confirm")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className={moneySecondaryButton}
                    onClick={() =>
                      setSheet({
                        kind: "reject",
                        id: s.id,
                        name: s.customer_name || "—",
                        amount: s.amount,
                      })
                    }
                  >
                    {t("admin.feeDebts.reject")}
                  </button>
                </div>
                {s.proof_path && !openedReceipts.has(s.id) ? (
                  <p id={`fee-receipt-${s.id}`} className="text-[13px] font-semibold">
                    {t("admin.feeDebts.openReceiptFirst")}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {data.overpaid.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-[15px] font-bold text-destructive">
            {t("admin.feeDebts.overpaid")}
          </h3>
          <ul className={listClass}>
            {data.overpaid.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <p className="min-w-0 font-bold">
                  {t("admin.feeDebts.overpaidLine", {
                    name: s.customer_name || "—",
                    amount: formatEGP(s.refund_amount ?? s.amount),
                  })}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  className={moneyPrimaryButton}
                  onClick={() =>
                    setSheet({
                      kind: "refund",
                      id: s.id,
                      name: s.customer_name || "—",
                      amount: s.refund_amount ?? s.amount,
                    })
                  }
                >
                  {t("admin.feeDebts.recordRefund")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {data.debts.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-[15px] font-bold">{t("admin.feeDebts.open")}</h3>
          <ul className={listClass}>
            {data.debts.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    {d.customer_name || "—"} · {formatEGP(d.amount)}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {t(`admin.feeDebts.kind.${d.kind}`)} · {t("adminOps.booking")}{" "}
                    <bdi dir="ltr">{bookingCode(d.booking_id)}</bdi> ·{" "}
                    {adminDate(d.created_at, lang, false)}
                  </p>
                  {d.carried_booking_id ? (
                    <p className="text-[13px] text-muted-foreground">
                      {t("admin.feeDebts.carriedOn")}{" "}
                      <bdi dir="ltr">{bookingCode(d.carried_booking_id)}</bdi>
                    </p>
                  ) : null}
                </div>
                {/* The database refuses a fee the customer is paying with an active booking. */}
                <button
                  type="button"
                  disabled={busy}
                  className={moneySecondaryButton}
                  onClick={() =>
                    setSheet({
                      kind: "waive",
                      id: d.id,
                      name: d.customer_name || "—",
                      amount: d.amount,
                    })
                  }
                >
                  {t("admin.feeDebts.waive")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {approve ? (
        <MoneyConfirmSheet
          title={t("admin.feeDebts.approveTitle", {
            amount: formatEGP(approve.amount),
            name: approve.name,
          })}
          name={approve.name}
          amount={formatEGP(approve.amount)}
          result={t("admin.feeDebts.approveBody")}
          confirmLabel={t("admin.feeDebts.confirm")}
          busy={review.isPending}
          onCancel={() => setApprove(null)}
          onConfirm={() =>
            review.mutate({ id: approve.id, approve: true }, { onSuccess: ok, onError: fail })
          }
        />
      ) : null}

      {sheet ? (
        <MoneyConfirmSheet
          title={t(`admin.feeDebts.${sheet.kind === "refund" ? "recordRefund" : sheet.kind}`)}
          name={sheet.name}
          amount={formatEGP(sheet.amount)}
          result={t(
            sheet.kind === "reject"
              ? "admin.feeDebts.rejectHint"
              : sheet.kind === "refund"
                ? "admin.feeDebts.recordRefundHint"
                : "admin.feeDebts.waiveHint",
          )}
          confirmLabel={t(`admin.feeDebts.${sheet.kind === "refund" ? "recordRefund" : sheet.kind}`)}
          reasonLabel={
            sheet.kind === "refund"
              ? t("admin.paymentSituation.refundReference")
              : t("adminReview.reason")
          }
          destructive={sheet.kind !== "refund"}
          busy={busy}
          onCancel={() => setSheet(null)}
          onConfirm={(reason) =>
            sheet.kind === "reject"
              ? review.mutate(
                  { id: sheet.id, approve: false, reason },
                  { onSuccess: ok, onError: fail },
                )
              : sheet.kind === "refund"
                ? refundOverpayment.mutate(
                    { id: sheet.id, reference: reason },
                    { onSuccess: ok, onError: fail },
                  )
                : waive.mutate({ id: sheet.id, reason }, { onSuccess: ok, onError: fail })
          }
        />
      ) : null}
    </section>
  );
}
