import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { bookingCode, operationDate } from "@/components/admin/operations";
import { opsButton, opsPrimary } from "@/components/admin/ops/OpsKit";
import { readFailed } from "@/lib/query/readPolicy";
import {
  useAdminOpenHeldMoney,
  useDecideBookingHeldMoney,
  type AdminHeldMoneyRow,
} from "@/lib/db/admin-held-money-queries";
import { formatEGP } from "@/lib/format";

type PendingConfirm = {
  holdId: string;
  outcome: "customer" | "provider" | "split";
  customerAmount?: number;
  providerAmount?: number;
  amountHeld: number | null;
};

export function AdminHeldMoneyQueue() {
  const { t, i18n } = useTranslation();
  const q = useAdminOpenHeldMoney();
  const decide = useDecideBookingHeldMoney();
  const [notesByHold, setNotesByHold] = useState<Record<string, string>>({});
  const [splitByHold, setSplitByHold] = useState<
    Record<string, { customer: string; provider: string }>
  >({});
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  const formatRowReason = (row: AdminHeldMoneyRow) => {
    if (row.source === "cancel_after_start" && row.cancel_reason_label_ar) {
      return row.cancel_reason_label_ar;
    }
    const code = row.reason_code?.trim();
    if (!code) return null;
    if (row.source === "lesson_report") {
      const key = `onlineLesson.lessonReportCategories.${code}`;
      const label = t(key);
      return label !== key ? label : code;
    }
    if (row.source === "attendance_review") {
      const key = `admin.bookings.onlineReviewReasons.${code}`;
      const label = t(key);
      return label !== key ? label : code;
    }
    return code;
  };

  const splitPreview = useMemo(() => {
    if (!pending || pending.outcome !== "split") return null;
    const customer = Number(splitByHold[pending.holdId]?.customer ?? 0);
    const providerGross = Number(splitByHold[pending.holdId]?.provider ?? 0);
    return { customer, providerGross };
  }, [pending, splitByHold]);

  if (readFailed(q)) {
    return (
      <AdminQueryError
        compact
        message={`${t("admin.heldMoney.title")}: ${t("common.errorTitle")}`}
        onRetry={() => void q.refetch()}
      />
    );
  }
  if (q.isLoading || !q.data?.length) return null;

  const noteFor = (holdId: string) => notesByHold[holdId] ?? "";

  const askConfirm = (
    holdId: string,
    outcome: "customer" | "provider" | "split",
    amountHeld: number | null,
    amounts?: { customer?: number; provider?: number },
  ) => {
    const reason = noteFor(holdId).trim();
    if (!reason) {
      toast.error(t("admin.heldMoney.reasonRequired"));
      return;
    }
    setPending({ holdId, outcome, amountHeld, ...amounts });
  };

  const runDecision = () => {
    if (!pending) return;
    const reason = noteFor(pending.holdId).trim();
    const amounts =
      pending.outcome === "split"
        ? {
            customer: Number(splitByHold[pending.holdId]?.customer),
            provider: Number(splitByHold[pending.holdId]?.provider),
          }
        : pending.outcome === "customer"
          ? { customer: pending.amountHeld ?? undefined }
          : { provider: pending.amountHeld ?? undefined };

    decide.mutate(
      {
        holdId: pending.holdId,
        outcome: pending.outcome,
        customerAmount: amounts.customer ?? null,
        providerAmount: amounts.provider ?? null,
        note: reason,
        idempotencyKey: `${pending.outcome}-${Date.now()}`,
      },
      {
        onSuccess: () => {
          toast.success(t("admin.heldMoney.settled"));
          setPending(null);
        },
        onError: (e: unknown) => toast.error(adminErrorText(t, e, t("common.error"))),
      },
    );
  };

  return (
    <div id="held-money-queue" className="scroll-mt-24 space-y-3 rounded-[18px] bg-surface p-4">
      <p className="text-[17px] font-bold">{t("admin.heldMoney.title")}</p>
      <ul className="divide-y divide-border/60 text-[14px]">
        {q.data.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center gap-2 py-3"
            data-testid="admin-held-money-row"
          >
            <Link
              to="/admin/bookings"
              search={{ booking: row.booking_id }}
              className="font-mono text-brand-text hover:underline"
            >
              <bdi dir="ltr">{bookingCode(row.booking_id)}</bdi>
            </Link>
            {(row.customer_name || row.provider_name) && (
              <span className="text-muted-foreground">
                {[row.customer_name, row.provider_name].filter(Boolean).join(" · ")}
              </span>
            )}
            <span className="text-muted-foreground">
              {t(`admin.heldMoney.sources.${row.source}`)}
            </span>
            {row.lesson_start ? (
              <span className="text-muted-foreground">
                {operationDate(row.lesson_start, i18n.language)}
              </span>
            ) : null}
            {row.waiting_minutes != null ? (
              <span className="text-muted-foreground">
                {t("admin.heldMoney.waitingMinutes", { count: row.waiting_minutes })}
              </span>
            ) : null}
            {row.carried_fees_amount != null && row.carried_fees_amount > 0 ? (
              <span className="text-muted-foreground">
                {t("admin.heldMoney.carriedFeesLine", {
                  amount: formatEGP(row.carried_fees_amount),
                })}
              </span>
            ) : null}
            {row.customer_joined != null && row.provider_joined != null ? (
              <span className="w-full text-[13px] text-muted-foreground">
                {t("admin.heldMoney.sessionJoined", {
                  customer: row.customer_joined
                    ? t("admin.heldMoney.joinedYes")
                    : t("admin.heldMoney.joinedNo"),
                  provider: row.provider_joined
                    ? t("admin.heldMoney.joinedYes")
                    : t("admin.heldMoney.joinedNo"),
                })}
                {row.overlap_minutes != null
                  ? ` · ${t("admin.heldMoney.overlapMinutes", { count: row.overlap_minutes })}`
                  : ""}
              </span>
            ) : null}
            {formatRowReason(row) ? (
              <span className="w-full text-[13px] text-muted-foreground">
                {formatRowReason(row)}
              </span>
            ) : null}
            {row.source === "lesson_report" && row.report_id ? (
              <Link
                to="/admin/reports"
                className="text-[13px] font-semibold text-brand-text hover:underline"
              >
                {t("admin.heldMoney.openReport")}
              </Link>
            ) : null}
            {row.amount_held != null ? (
              <span className="font-semibold">{formatEGP(row.amount_held)}</span>
            ) : (
              <span className="text-muted-foreground">{t("admin.heldMoney.awaitingReceipt")}</span>
            )}
            <span className="text-muted-foreground">
              {operationDate(row.created_at, i18n.language)}
            </span>
            <label className="w-full text-[13px] text-muted-foreground">
              {t("admin.heldMoney.reasonLabel")}
              <textarea
                className="mt-1 w-full rounded-xl border border-border/60 bg-surface-2 p-2 text-[14px]"
                rows={2}
                value={noteFor(row.id)}
                onChange={(e) => setNotesByHold((m) => ({ ...m, [row.id]: e.target.value }))}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={opsPrimary}
                disabled={decide.isPending || row.amount_held == null}
                onClick={() => askConfirm(row.id, "customer", row.amount_held)}
              >
                {t("admin.heldMoney.outcomes.customer")}
              </button>
              <button
                type="button"
                className={opsButton}
                disabled={decide.isPending || row.amount_held == null}
                onClick={() => askConfirm(row.id, "provider", row.amount_held)}
              >
                {t("admin.heldMoney.outcomes.provider")}
              </button>
              <button
                type="button"
                className={opsButton}
                disabled={decide.isPending || row.amount_held == null}
                onClick={() =>
                  setSplitByHold((m) => ({
                    ...m,
                    [row.id]: m[row.id] ?? { customer: "", provider: "" },
                  }))
                }
              >
                {t("admin.heldMoney.outcomes.split")}
              </button>
            </div>
            {splitByHold[row.id] ? (
              <div className="flex w-full flex-wrap items-end gap-2 rounded-xl bg-surface-2 p-2">
                <label className="text-[12px]">
                  {t("admin.heldMoney.customerAmount")}
                  <input
                    className="mt-1 block w-28 rounded-lg border border-border/60 p-1"
                    inputMode="decimal"
                    value={splitByHold[row.id]!.customer}
                    onChange={(e) =>
                      setSplitByHold((m) => ({
                        ...m,
                        [row.id]: { ...m[row.id]!, customer: e.target.value },
                      }))
                    }
                  />
                </label>
                <label className="text-[12px]">
                  {t("admin.heldMoney.providerAmount")}
                  <input
                    className="mt-1 block w-28 rounded-lg border border-border/60 p-1"
                    inputMode="decimal"
                    value={splitByHold[row.id]!.provider}
                    onChange={(e) =>
                      setSplitByHold((m) => ({
                        ...m,
                        [row.id]: { ...m[row.id]!, provider: e.target.value },
                      }))
                    }
                  />
                </label>
                <button
                  type="button"
                  className={opsPrimary}
                  disabled={decide.isPending}
                  onClick={() =>
                    askConfirm(row.id, "split", row.amount_held, {
                      customer: Number(splitByHold[row.id]!.customer),
                      provider: Number(splitByHold[row.id]!.provider),
                    })
                  }
                >
                  {t("admin.heldMoney.applySplit")}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {pending ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-md rounded-2xl bg-surface p-4 shadow-lg">
            <p className="text-[17px] font-bold">{t("admin.heldMoney.confirmTitle")}</p>
            <p className="mt-2 text-[14px] text-muted-foreground">
              {t("admin.heldMoney.confirm", {
                outcome: t(`admin.heldMoney.outcomes.${pending.outcome}`),
              })}
            </p>
            {splitPreview ? (
              <p className="mt-2 text-[13px]">
                {t("admin.heldMoney.previewSplit", {
                  customer: formatEGP(splitPreview.customer),
                  provider: formatEGP(splitPreview.providerGross),
                })}
              </p>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={opsButton} onClick={() => setPending(null)}>
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className={opsPrimary}
                disabled={decide.isPending}
                onClick={runDecision}
              >
                {t("admin.heldMoney.confirmAction")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
