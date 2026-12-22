import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";

/**
 * The confirm sheet of every admin action that moves or records money: who, how
 * much and what happens, with a button that says what it does. When the action
 * needs a written reason or reference, pass `reasonLabel`; the button stays off
 * until it is filled.
 */
export function MoneyConfirmSheet({
  title,
  name,
  amount,
  result,
  confirmLabel,
  reasonLabel,
  destructive = false,
  busy = false,
  disabled = false,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  name: string;
  /** Formatted money, or the words shown while it is being worked out. */
  amount: string;
  result: ReactNode;
  confirmLabel: string;
  reasonLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  return (
    <AdminConfirmModal
      open
      title={title}
      destructive={destructive}
      busy={busy}
      confirmDisabled={disabled || (reasonLabel != null && !reason.trim())}
      confirmLabel={confirmLabel}
      cancelLabel={t("common.back")}
      onCancel={onCancel}
      onConfirm={() => onConfirm(reason.trim())}
    >
      <MoneySummary name={name} amount={amount} result={result} />
      {children}
      {reasonLabel != null ? (
        <label className="mt-3 block text-sm font-semibold">
          {reasonLabel}
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="mt-2 w-full rounded-xl border border-border bg-surface p-3 text-sm"
          />
        </label>
      ) : null}
    </AdminConfirmModal>
  );
}

/** Name, amount and result, the same three lines in every money sheet. */
export function MoneySummary({
  name,
  amount,
  result,
}: {
  name: string;
  amount: string;
  result: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <dl className="mt-3 grid gap-2 rounded-xl bg-surface-2 p-3 text-sm">
      <div className="flex justify-between gap-3">
        <dt className="shrink-0 text-muted-foreground">{t("adminMoney.sheet.name")}</dt>
        <dd className="min-w-0 break-words text-end font-bold">{name}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="shrink-0 text-muted-foreground">{t("adminMoney.sheet.amount")}</dt>
        <dd className="font-bold tabular-nums">{amount}</dd>
      </div>
      <div className="grid gap-1">
        <dt className="text-muted-foreground">{t("adminMoney.sheet.result")}</dt>
        <dd className="font-semibold">{result}</dd>
      </div>
    </dl>
  );
}
