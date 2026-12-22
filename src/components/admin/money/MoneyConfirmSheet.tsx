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
  result: string;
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
      money={{ name, amount, result }}
      destructive={destructive}
      busy={busy}
      confirmDisabled={disabled || (reasonLabel != null && !reason.trim())}
      confirmLabel={confirmLabel}
      cancelLabel={t("common.back")}
      onCancel={onCancel}
      onConfirm={() => onConfirm(reason.trim())}
    >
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
