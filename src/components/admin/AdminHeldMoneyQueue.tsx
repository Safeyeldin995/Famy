import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { bookingCode, operationDate } from "@/components/admin/operations";
import { opsButton, opsPrimary } from "@/components/admin/ops/OpsKit";
import { readFailed } from "@/lib/query/readPolicy";
import { useAdminOpenHeldMoney, useDecideBookingHeldMoney } from "@/lib/db/admin-held-money-queries";
import { formatEGP } from "@/lib/format";

export function AdminHeldMoneyQueue() {
  const { t, i18n } = useTranslation();
  const q = useAdminOpenHeldMoney();
  const decide = useDecideBookingHeldMoney();
  const [splitHoldId, setSplitHoldId] = useState<string | null>(null);
  const [customerPart, setCustomerPart] = useState("");
  const [providerPart, setProviderPart] = useState("");
  const [note, setNote] = useState("");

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

  const runDecision = (
    holdId: string,
    outcome: "customer" | "provider" | "split",
    amounts?: { customer?: number; provider?: number },
  ) => {
    const reason = note.trim();
    if (!reason) {
      toast.error(t("admin.heldMoney.reasonRequired"));
      return;
    }
    if (
      !window.confirm(
        t("admin.heldMoney.confirm", {
          outcome: t(`admin.heldMoney.outcomes.${outcome}`),
        }),
      )
    ) {
      return;
    }
    decide.mutate(
      {
        holdId,
        outcome,
        customerAmount: amounts?.customer ?? null,
        providerAmount: amounts?.provider ?? null,
        note: reason,
        idempotencyKey: `${outcome}-${Date.now()}`,
      },
      {
        onSuccess: () => {
          toast.success(t("admin.heldMoney.settled"));
          setSplitHoldId(null);
          setNote("");
        },
        onError: (e: unknown) => toast.error(adminErrorText(t, e, t("common.error"))),
      },
    );
  };

  return (
    <div id="held-money-queue" className="scroll-mt-24 space-y-3 rounded-[18px] bg-surface p-4">
      <p className="text-[17px] font-bold">{t("admin.heldMoney.title")}</p>
      <label className="block text-[13px] text-muted-foreground">
        {t("admin.heldMoney.reasonLabel")}
        <textarea
          className="mt-1 w-full rounded-xl border border-border/60 bg-surface-2 p-2 text-[14px]"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <ul className="divide-y divide-border/60 text-[14px]">
        {q.data.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 py-3" data-testid="admin-held-money-row">
            <Link
              to="/admin/bookings"
              search={{ booking: row.booking_id }}
              className="font-mono text-brand-text hover:underline"
            >
              <bdi dir="ltr">{bookingCode(row.booking_id)}</bdi>
            </Link>
            <span className="text-muted-foreground">{t(`admin.heldMoney.sources.${row.source}`)}</span>
            {row.amount_held != null && <span className="font-semibold">{formatEGP(row.amount_held)}</span>}
            <span className="text-muted-foreground">{operationDate(row.created_at, i18n.language)}</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={opsPrimary}
                disabled={decide.isPending}
                onClick={() => runDecision(row.id, "customer", { customer: row.amount_held ?? undefined })}
              >
                {t("admin.heldMoney.outcomes.customer")}
              </button>
              <button
                type="button"
                className={opsButton}
                disabled={decide.isPending}
                onClick={() => runDecision(row.id, "provider", { provider: row.amount_held ?? undefined })}
              >
                {t("admin.heldMoney.outcomes.provider")}
              </button>
              <button
                type="button"
                className={opsButton}
                disabled={decide.isPending}
                onClick={() => setSplitHoldId(row.id)}
              >
                {t("admin.heldMoney.outcomes.split")}
              </button>
            </div>
            {splitHoldId === row.id && (
              <div className="flex w-full flex-wrap items-end gap-2 rounded-xl bg-surface-2 p-2">
                <label className="text-[12px]">
                  {t("admin.heldMoney.customerAmount")}
                  <input
                    className="mt-1 block w-28 rounded-lg border border-border/60 p-1"
                    inputMode="decimal"
                    value={customerPart}
                    onChange={(e) => setCustomerPart(e.target.value)}
                  />
                </label>
                <label className="text-[12px]">
                  {t("admin.heldMoney.providerAmount")}
                  <input
                    className="mt-1 block w-28 rounded-lg border border-border/60 p-1"
                    inputMode="decimal"
                    value={providerPart}
                    onChange={(e) => setProviderPart(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className={opsPrimary}
                  disabled={decide.isPending}
                  onClick={() =>
                    runDecision(row.id, "split", {
                      customer: Number(customerPart),
                      provider: Number(providerPart),
                    })
                  }
                >
                  {t("admin.heldMoney.applySplit")}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}