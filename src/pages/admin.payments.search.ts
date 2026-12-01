import type { PaymentQueueTab } from "@/lib/db/admin-daily-ops-queries";

export type AdminPaymentsTab = PaymentQueueTab | "fee_payments" | "guarantee" | "all";
export type AdminPaymentsSearch = { tab?: AdminPaymentsTab; status?: string };

const ALLOWED_TABS: AdminPaymentsTab[] = [
  "needs_action",
  "refunds_due",
  "receipts_ready",
  "receipts_waiting",
  "cash_to_confirm",
  "paymob",
  "fee_payments",
  "guarantee",
  "all",
];

export function parseAdminPaymentsSearch(search: Record<string, unknown>): AdminPaymentsSearch {
  const tab = search.tab;
  return {
    tab:
      typeof tab === "string" && ALLOWED_TABS.includes(tab as AdminPaymentsTab)
        ? (tab as AdminPaymentsTab)
        : "needs_action",
    ...(typeof search.status === "string" ? { status: search.status } : {}),
  };
}
