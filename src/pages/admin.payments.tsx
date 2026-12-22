import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { paymentStatusLabel } from "@/lib/settlement/moneyText";
import { useAdminCashLedgerBookings, useAdminPaymentsList } from "@/lib/db/admin-queries";
import {
  useAdminPaymentQueue,
  useAdminPaymentQueueCounts,
  type PaymentQueueTab,
} from "@/lib/db/admin-daily-ops-queries";
import { formatEGP } from "@/lib/format";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminResponsiveTable } from "@/components/admin/AdminTable";
import { FeeDebtsPanel } from "@/components/admin/FeeDebtsPanel";
import { GuaranteeReviewPanel } from "@/components/admin/GuaranteeReviewPanel";
import { bookingCode, operationDate, paymentStatuses } from "@/components/admin/operations";
import {
  describePayment,
  PaymentActionDialog,
  PaymentRowActions,
  PaymentStatusPill,
  type PaymentActionKind,
} from "@/components/admin/money/PaymentActions";

import { type AdminPaymentsTab as PaymentsTab } from "./admin.payments.search";

const routeApi = getRouteApi("/admin/payments");

type CountKey =
  | "needs_action"
  | "receipts_waiting"
  | "refunds_due"
  | "receipts_ready"
  | "cash_to_confirm"
  | "paymob"
  | "fee_payments";

/** At most five tabs; the other lists live in the one filter menu. */
const MAIN_TABS: {
  key: "needs_action" | "receipts_waiting" | "refunds_due" | "paid" | "all";
  labelKey: string;
  search: { tab: PaymentsTab; status?: string };
  countKey?: CountKey;
}[] = [
  {
    key: "needs_action",
    labelKey: "admin.paymentsQueue.needsAction",
    search: { tab: "needs_action" },
    countKey: "needs_action",
  },
  {
    key: "receipts_waiting",
    labelKey: "admin.paymentsQueue.receiptsWaiting",
    search: { tab: "receipts_waiting" },
    countKey: "receipts_waiting",
  },
  {
    key: "refunds_due",
    labelKey: "admin.paymentsQueue.refunds",
    search: { tab: "refunds_due" },
    countKey: "refunds_due",
  },
  {
    key: "paid",
    labelKey: "admin.paymentsQueue.paid",
    search: { tab: "all", status: "captured" },
  },
  { key: "all", labelKey: "admin.paymentsQueue.all", search: { tab: "all" } },
];

/** Lists of the «needs your decision» tab that the menu narrows it to. */
const DECISION_FILTERS: { tab: PaymentsTab; labelKey: string; countKey?: CountKey }[] = [
  { tab: "needs_action", labelKey: "admin.paymentsQueue.allDecisions" },
  { tab: "receipts_ready", labelKey: "admin.paymentsQueue.receipts", countKey: "receipts_ready" },
  { tab: "cash_to_confirm", labelKey: "admin.paymentsQueue.cash", countKey: "cash_to_confirm" },
  { tab: "paymob", labelKey: "admin.paymentsQueue.paymob", countKey: "paymob" },
  { tab: "fee_payments", labelKey: "admin.paymentsQueue.fees", countKey: "fee_payments" },
  { tab: "guarantee", labelKey: "admin.paymentsQueue.guarantee" },
];

const DECISION_TABS = new Set<PaymentsTab>(DECISION_FILTERS.map((f) => f.tab));

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export function AdminPayments({ search }: { search: { tab?: PaymentsTab; status?: string } }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const tab = search.tab ?? "needs_action";
  const allStatus = tab === "all" ? (search.status ?? "") : "";
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ kind: PaymentActionKind; payment: any } | null>(null);
  const recoverKeys = useRef(new Map<string, string>());
  const debouncedQuery = useDebounced(query, 300);
  const counts = useAdminPaymentQueueCounts();
  const ownPanel = tab === "fee_payments" || tab === "guarantee";
  const queueTab: PaymentQueueTab | null =
    tab === "all" || ownPanel ? null : (tab as PaymentQueueTab);
  const queue = useAdminPaymentQueue(
    queueTab ?? "needs_action",
    page,
    debouncedQuery,
    50,
    queueTab != null,
  );
  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, tab, allStatus]);
  const allQ = useAdminPaymentsList(debouncedQuery, allStatus, tab === "all" ? page : 0);
  const paymentRows: any[] =
    tab === "all" ? (allQ.data?.items ?? []) : ownPanel ? [] : (queue.data?.items ?? []);
  const cashLedger = useAdminCashLedgerBookings(
    paymentRows
      .filter((p) => p.booking?.status === "completed" && p.status !== "captured")
      .map((p) => p.booking_id),
  );
  const recorded = cashLedger.data ?? new Set<string>();
  const feePayments = counts.data?.fee_payments ?? 0;
  const loading = tab === "all" ? allQ.isLoading : ownPanel ? counts.isLoading : queue.isLoading;
  const error = tab === "all" ? allQ.isError : ownPanel ? counts.isError : queue.isError;
  // The rows on screen are not yet the results for what the admin typed or picked.
  const stale =
    query !== debouncedQuery ||
    (tab === "all" ? allQ.isPlaceholderData : !ownPanel && queue.isPlaceholderData);
  const refetch =
    tab === "all"
      ? () => allQ.refetch()
      : ownPanel
        ? () => counts.refetch()
        : () => queue.refetch();

  const activeTab =
    tab === "all"
      ? allStatus === "captured"
        ? "paid"
        : "all"
      : DECISION_TABS.has(tab)
        ? "needs_action"
        : tab;
  const countOf = (key?: CountKey) =>
    key && counts.data ? Number(counts.data[key] ?? 0).toLocaleString("en-US") : null;

  const filterValue = tab === "all" ? `status:${allStatus}` : tab;
  const onFilter = (value: string) => {
    const next = value.startsWith("status:")
      ? { tab: "all" as const, ...(value.length > 7 ? { status: value.slice(7) } : {}) }
      : { tab: value as PaymentsTab };
    void navigate({ to: "/admin/payments", search: next });
  };

  const total = (tab === "all" ? allQ.data?.total : queue.data?.total) ?? 0;

  return (
    <div className="space-y-4 px-4 py-5 text-sm sm:px-7">
      <nav
        aria-label={t("admin.paymentsQueue.title")}
        className="flex gap-1 overflow-x-auto border-b border-border/60"
      >
        {MAIN_TABS.map((item) => {
          const n = countOf(item.countKey);
          const active = activeTab === item.key;
          return (
            <Link
              key={item.key}
              to="/admin/payments"
              search={item.search}
              aria-current={active ? "page" : undefined}
              className={`focus-ring inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-[3px] px-3 text-[15px] font-bold ${
                active ? "border-brand text-foreground" : "border-transparent text-muted-foreground"
              }`}
            >
              {t(item.labelKey)}
              {n && n !== "0" ? (
                <span
                  className={`rounded-full px-2 text-[13px] tabular-nums ${
                    active ? "bg-brand text-brand-foreground" : "bg-muted"
                  }`}
                >
                  {n}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap gap-2">
        {ownPanel ? null : (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("adminOps.search")}
            aria-label={t("adminOps.search")}
            className="min-h-11 min-w-0 flex-1 basis-56 rounded-xl bg-surface px-4 text-[15px]"
          />
        )}
        <select
          aria-label={t("admin.paymentsQueue.filter")}
          value={filterValue}
          onChange={(e) => onFilter(e.target.value)}
          className="focus-ring min-h-11 max-w-full rounded-xl bg-surface px-3 text-sm font-semibold"
        >
          <optgroup label={t("admin.paymentsQueue.needsAction")}>
            {DECISION_FILTERS.map((f) => {
              const n = countOf(f.countKey);
              return (
                <option key={f.tab} value={f.tab}>
                  {t(f.labelKey)}
                  {n && n !== "0" ? ` (${n})` : ""}
                </option>
              );
            })}
          </optgroup>
          <optgroup label={t("admin.paymentsQueue.otherLists")}>
            <option value="receipts_waiting">{t("admin.paymentsQueue.receiptsWaiting")}</option>
            <option value="refunds_due">{t("admin.paymentsQueue.refunds")}</option>
          </optgroup>
          <optgroup label={t("admin.paymentsQueue.byStatus")}>
            {["", ...paymentStatuses].map((s) => (
              <option key={s} value={`status:${s}`}>
                {s ? paymentStatusLabel(s, t) : t("adminOps.allPayments")}
              </option>
            ))}
          </optgroup>
        </select>
      </div>

      {tab === "needs_action" && feePayments > 0 ? (
        // Fee payments are decisions too: the sidebar badge counts them with this list.
        <Link
          to="/admin/payments"
          search={{ tab: "fee_payments" }}
          className="focus-ring inline-flex min-h-11 items-center rounded-full bg-surface px-4 text-sm font-bold text-brand-text"
        >
          {t("admin.paymentsQueue.feePaymentsWaiting", { count: feePayments })}
        </Link>
      ) : null}

      {tab === "fee_payments" ? (
        <FeeDebtsPanel />
      ) : tab === "guarantee" ? (
        <GuaranteeReviewPanel />
      ) : loading ? (
        <p>{t("adminOps.loading")}</p>
      ) : error ? (
        <AdminQueryError message={t("adminOps.loadError")} onRetry={refetch} />
      ) : !paymentRows.length ? (
        <AdminEmptyState title={t("admin.payments.noResults")} />
      ) : (
        <>
          <div
            aria-busy={stale}
            data-testid="payment-list"
            className={`transition-opacity ${stale ? "opacity-60" : ""}`}
          >
            <AdminResponsiveTable
              rows={paymentRows}
              rowKey={(p) => p.id ?? `unmapped-${describePayment(p, false).unmappedTx}`}
              columns={[
                {
                  key: "customer",
                  primary: true,
                  header: t("adminMoney.col.customer"),
                  cell: (p) => {
                    const d = describePayment(p, false);
                    return (
                      <>
                        <span data-testid="admin-row" className="block text-[15px] font-bold">
                          {d.customerName || "—"}
                        </span>
                        {d.providerName ? (
                          <span className="block text-[13px] font-normal text-muted-foreground">
                            {t("adminMoney.withProvider", { name: d.providerName })}
                          </span>
                        ) : null}
                      </>
                    );
                  },
                },
                {
                  key: "booking",
                  header: t("adminOps.booking"),
                  cell: (p) => (
                    <>
                      <Link
                        className="focus-ring inline-flex min-h-6 items-center font-bold text-brand-text underline-offset-2 hover:underline"
                        to="/admin/bookings"
                        search={{ booking: p.booking_id }}
                        aria-label={`${t("adminOps.booking")} ${bookingCode(p.booking_id)}`}
                      >
                        <bdi dir="ltr">{bookingCode(p.booking_id)}</bdi>
                      </Link>
                      <span className="block text-[13px] text-muted-foreground">
                        {operationDate(p.created_at, i18n.language)}
                      </span>
                    </>
                  ),
                },
                {
                  key: "method",
                  header: t("adminMoney.col.method"),
                  cell: (p) =>
                    t(`adminOps.methods.${p.method}`, {
                      defaultValue: i18n.language.startsWith("ar")
                        ? p.payment_method_name_ar || t("adminOps.unknown")
                        : p.payment_method_name_en || t("adminOps.unknown"),
                    }),
                },
                {
                  key: "amount",
                  header: t("adminMoney.col.amount"),
                  nowrap: true,
                  cell: (p) => <strong>{formatEGP(Number(p.amount ?? 0))}</strong>,
                },
                {
                  key: "status",
                  badge: true,
                  header: t("adminMoney.col.status"),
                  cell: (p) => (
                    <PaymentStatusPill payment={p} cashRecorded={recorded.has(p.booking_id)} />
                  ),
                },
              ]}
              actions={(p) => (
                <PaymentRowActions
                  payment={p}
                  cashRecorded={recorded.has(p.booking_id)}
                  open={(kind) => setOpen({ kind, payment: p })}
                />
              )}
            />
          </div>
          {total > 50 ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="focus-ring min-h-11 rounded-xl bg-surface px-4 font-semibold disabled:opacity-50"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                {t("admin.auditLog.prev")}
              </button>
              <button
                type="button"
                className="focus-ring min-h-11 rounded-xl bg-surface px-4 font-semibold disabled:opacity-50"
                disabled={(page + 1) * 50 >= total}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("admin.auditLog.next")}
              </button>
            </div>
          ) : null}
        </>
      )}

      {open ? (
        <PaymentActionDialog
          kind={open.kind}
          payment={open.payment}
          cashRecorded={recorded.has(open.payment.booking_id)}
          recoverKeys={recoverKeys}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}
export function AdminPaymentsRoute() {
  return <AdminPayments search={routeApi.useSearch()} />;
}
