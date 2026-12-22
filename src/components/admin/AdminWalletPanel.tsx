import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { formatEGP } from "@/lib/format/egp";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { adminDate } from "@/components/admin/adminPresentation";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { MoneySummary } from "@/components/admin/money/MoneyConfirmSheet";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { bookingCode } from "@/components/admin/operations";
import {
  type WalletCategory,
  WALLET_CATEGORIES,
  useAdminCustomerWalletHistory,
  useAdminWalletAdjust,
} from "@/lib/db/admin-wallet-ops-queries";

const PAGE_SIZE = 20;

/** Customer page: balance, add / deduct, and the full wallet history. */
export function AdminWalletPanel({
  customerId,
  customerName,
}: {
  customerId: string;
  customerName: string;
}) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(0);
  const q = useAdminCustomerWalletHistory(customerId, page, PAGE_SIZE);
  const [direction, setDirection] = useState<"credit" | "debit" | null>(null);
  const egp = (n: number) => formatEGP(n, undefined, i18n.language);

  return (
    <section
      className="rounded-[18px] bg-surface p-4"
      aria-label={t("adminWallet.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[17px] font-bold">{t("adminWallet.title")}</h3>
          <p className="text-[26px] font-bold tabular-nums">
            {q.data ? egp(q.data.balance) : "—"}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setDirection("credit")}
            className="focus-ring min-h-11 rounded-full bg-brand px-4 text-sm font-bold text-brand-foreground"
          >
            {t("adminWallet.add")}
          </button>
          <button
            type="button"
            onClick={() => setDirection("debit")}
            disabled={!q.data || q.data.balance <= 0}
            className="focus-ring min-h-11 rounded-full border border-border px-4 text-sm font-bold disabled:opacity-50"
          >
            {t("adminWallet.deduct")}
          </button>
        </div>
      </div>

      <h4 className="mt-4 text-[13px] font-bold text-muted-foreground">{t("adminWallet.history")}</h4>
      {q.isLoading ? (
        <p className="py-2 text-[13px] text-muted-foreground">{t("common.loading")}</p>
      ) : q.isError || !q.data ? (
        <AdminQueryError
          compact
          message={t("adminWallet.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : q.data.items.length === 0 ? (
        <p className="py-2 text-[13px] text-muted-foreground">{t("adminWallet.empty")}</p>
      ) : (
        <div className="mt-2">
          {/* #789: on a phone each move is a card, so an amount is never cut off. */}
          <ul className="space-y-2 sm:hidden">
            {q.data.items.map((e) => (
              <li key={e.id} className="rounded-xl border border-border/60 p-3 text-[13px]">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 font-semibold">
                    {t(`adminWallet.reason.${e.reason}`, {
                      defaultValue: t("adminWallet.reason.other"),
                    })}
                  </span>
                  <bdi
                    dir="ltr"
                    className={`shrink-0 whitespace-nowrap text-sm font-extrabold tabular-nums ${e.direction === "credit" ? "text-success" : ""}`}
                  >
                    {e.direction === "credit" ? "+" : "-"}
                    {egp(e.amount)}
                  </bdi>
                </div>
                <p className="mt-1 text-muted-foreground">
                  {adminDate(e.created_at, i18n.language)} ·{" "}
                  {e.admin_name ?? t("adminWallet.automatic")}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {t("adminWallet.col.balanceAfter")}:{" "}
                  <bdi dir="ltr" className="whitespace-nowrap tabular-nums">
                    {egp(e.balance_after)}
                  </bdi>
                </p>
                {e.category || e.note ? (
                  <p className="mt-1 break-words">
                    {e.category ? (
                      <span className="font-semibold">
                        {t(`adminWallet.category.${e.category}`)}
                      </span>
                    ) : null}
                    {e.category && e.note ? " · " : null}
                    {e.note ? <span className="text-muted-foreground">{e.note}</span> : null}
                  </p>
                ) : null}
                {e.booking_id ? (
                  <Link
                    to={"/admin/bookings" as const}
                    search={{ booking: e.booking_id } as never}
                    className="mt-1 inline-block font-mono text-brand-text hover:underline"
                  >
                    <bdi dir="ltr">{bookingCode(e.booking_id)}</bdi>
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[640px] text-start text-[13px]">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border/60">
                  <th className="py-2 pe-2 text-start font-semibold">
                    {t("adminWallet.col.date")}
                  </th>
                  <th className="py-2 pe-2 text-start font-semibold">
                    {t("adminWallet.col.move")}
                  </th>
                  <th className="py-2 pe-2 text-end font-semibold">
                    {t("adminWallet.col.amount")}
                  </th>
                  <th className="py-2 pe-2 text-end font-semibold">
                    {t("adminWallet.col.balanceAfter")}
                  </th>
                  <th className="py-2 pe-2 text-start font-semibold">{t("adminWallet.col.by")}</th>
                  <th className="py-2 pe-2 text-start font-semibold">
                    {t("adminWallet.col.reason")}
                  </th>
                  <th className="py-2 text-start font-semibold">{t("adminWallet.col.booking")}</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((e) => (
                  <tr key={e.id} className="border-b border-border/40 align-top">
                    <td className="py-2 pe-2 whitespace-nowrap">
                      {adminDate(e.created_at, i18n.language)}
                    </td>
                    <td className="py-2 pe-2">
                      {t(`adminWallet.reason.${e.reason}`, {
                        defaultValue: t("adminWallet.reason.other"),
                      })}
                    </td>
                    <td
                      className={`py-2 pe-2 text-end font-bold tabular-nums whitespace-nowrap ${e.direction === "credit" ? "text-success" : ""}`}
                    >
                      {e.direction === "credit" ? "+" : "-"}
                      {egp(e.amount)}
                    </td>
                    <td className="py-2 pe-2 text-end tabular-nums">{egp(e.balance_after)}</td>
                    <td className="py-2 pe-2">{e.admin_name ?? t("adminWallet.automatic")}</td>
                    <td className="py-2 pe-2 max-w-[16rem] break-words">
                      {e.category ? (
                        <span className="block font-semibold">
                          {t(`adminWallet.category.${e.category}`)}
                        </span>
                      ) : null}
                      {e.note ? (
                        <span className="block text-muted-foreground">{e.note}</span>
                      ) : null}
                    </td>
                    <td className="py-2">
                      {e.booking_id ? (
                        <Link
                          to={"/admin/bookings" as const}
                          search={{ booking: e.booking_id } as never}
                          className="font-mono text-brand-text hover:underline"
                        >
                          <bdi dir="ltr">{bookingCode(e.booking_id)}</bdi>
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {q.data.total > PAGE_SIZE ? (
            <div className="mt-2 flex items-center justify-between text-[13px]">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="focus-ring min-h-11 rounded-xl border border-border px-4 font-semibold disabled:opacity-50"
              >
                {t("adminWallet.newer")}
              </button>
              <span className="text-muted-foreground tabular-nums">
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, q.data.total)} /{" "}
                {q.data.total}
              </span>
              <button
                type="button"
                disabled={(page + 1) * PAGE_SIZE >= q.data.total}
                onClick={() => setPage((p) => p + 1)}
                className="focus-ring min-h-11 rounded-xl border border-border px-4 font-semibold disabled:opacity-50"
              >
                {t("adminWallet.older")}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {direction ? (
        <WalletAdjustModal
          customerId={customerId}
          customerName={customerName}
          direction={direction}
          balance={q.data?.balance ?? 0}
          onClose={() => setDirection(null)}
        />
      ) : null}
    </section>
  );
}

function WalletAdjustModal({
  customerId,
  customerName,
  direction,
  balance,
  onClose,
}: {
  customerId: string;
  customerName: string;
  direction: "credit" | "debit";
  balance: number;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const adjust = useAdminWalletAdjust();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<WalletCategory | null>(null);
  const [note, setNote] = useState("");
  const key = useRef(crypto.randomUUID());
  const egp = (n: number) => formatEGP(n, undefined, i18n.language);
  const value = Number(amount);
  const amountOk =
    Number.isFinite(value) && value > 0 && (direction === "credit" || value <= balance);
  const noteOk = category !== "other" || note.trim().length > 0;
  const ready = amountOk && !!category && noteOk;
  // #791: the first thing that keeps the button grey, in words.
  const blocker =
    amount.trim() === ""
      ? null
      : !Number.isFinite(value) || value <= 0
        ? t("adminWallet.amountPositive")
        : direction === "debit" && value > balance
          ? t("adminWallet.amountOverBalance", { amount: egp(balance) })
          : !category
            ? t("adminWallet.pickCategory")
            : !noteOk
              ? t("adminWallet.noteNeeded")
              : null;

  return (
    <AdminConfirmModal
      open
      title={
        direction === "credit"
          ? t("adminWallet.addTitle", { name: customerName })
          : t("adminWallet.deductTitle", { name: customerName })
      }
      confirmLabel={
        amountOk
          ? t(direction === "credit" ? "adminWallet.confirmAdd" : "adminWallet.confirmDeduct", {
              amount: egp(value),
            })
          : direction === "credit"
            ? t("adminWallet.add")
            : t("adminWallet.deduct")
      }
      destructive={direction === "debit"}
      confirmDisabled={!ready}
      busy={adjust.isPending}
      onCancel={onClose}
      onConfirm={() =>
        adjust.mutate(
          {
            customerId,
            direction,
            amount: value,
            category: category!,
            note,
            idempotencyKey: key.current,
          },
          {
            onSuccess: () => {
              toast.success(
                t(direction === "credit" ? "adminWallet.addSuccess" : "adminWallet.deductSuccess", {
                  amount: egp(value),
                }),
              );
              onClose();
            },
            onError: (e) => toast.error(adminErrorText(t, e, t("adminWallet.error"))),
          },
        )
      }
    >
      <MoneySummary
        name={customerName}
        amount={amountOk ? egp(value) : "—"}
        result={
          amountOk
            ? t("adminWallet.balanceAfterAdjust", {
                balance: egp(balance),
                after: egp(direction === "credit" ? balance + value : balance - value),
              })
            : t("adminWallet.balanceNow", { amount: egp(balance) })
        }
      />
      <div className="mt-3 grid gap-2">
        <label className="text-[13px] font-semibold" htmlFor="wallet-adjust-amount">
          {t("adminWallet.amount")}
        </label>
        <input
          id="wallet-adjust-amount"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          dir="ltr"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={amount.trim() !== "" && !amountOk}
          className="min-h-11 rounded-lg border border-border bg-surface px-3 text-sm"
        />
        <span className="text-[13px] font-semibold">{t("adminWallet.categoryRequired")}</span>
        <div
          className="flex flex-wrap gap-2"
          role="radiogroup"
          aria-label={t("adminWallet.category.label")}
        >
          {WALLET_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={category === c}
              onClick={() => setCategory(c)}
              className={`focus-ring min-h-11 rounded-full border px-4 text-sm font-semibold ${
                category === c ? "border-brand bg-brand/10 text-brand-text" : "border-border"
              }`}
            >
              {t(`adminWallet.category.${c}`)}
            </button>
          ))}
        </div>
        <label className="text-[13px] font-semibold" htmlFor="wallet-adjust-note">
          {category === "other" ? t("adminWallet.noteRequired") : t("adminWallet.note")}
        </label>
        <textarea
          id="wallet-adjust-note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("adminWallet.notePlaceholder")}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        />
        {blocker ? (
          <p role="status" className="text-[13px] font-semibold text-brand-text">
            {blocker}
          </p>
        ) : null}
      </div>
    </AdminConfirmModal>
  );
}
