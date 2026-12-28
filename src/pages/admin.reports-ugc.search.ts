export const ADMIN_REPORTS_UGC_TABS = ["reports", "incidents", "blocks"] as const;
export type AdminReportsUgcTab = (typeof ADMIN_REPORTS_UGC_TABS)[number];
export const ADMIN_REPORTS_UGC_DEFAULT_TAB: AdminReportsUgcTab = "reports";

export function parseAdminReportsUgcSearch(search: Record<string, unknown>): {
  tab?: AdminReportsUgcTab;
} {
  return ADMIN_REPORTS_UGC_TABS.includes(search.tab as AdminReportsUgcTab)
    ? { tab: search.tab as AdminReportsUgcTab }
    : {};
}

export function resolveAdminReportsUgcTab(tab: unknown): AdminReportsUgcTab {
  return ADMIN_REPORTS_UGC_TABS.includes(tab as AdminReportsUgcTab)
    ? (tab as AdminReportsUgcTab)
    : ADMIN_REPORTS_UGC_DEFAULT_TAB;
}
