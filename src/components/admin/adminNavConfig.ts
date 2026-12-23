/** One page reachable from the admin navigation. */
export type AdminNavTab = {
  to: string;
  labelKey: string;
  exact?: boolean;
  /** Extra search params that make this a different view of the same route. */
  search?: Record<string, string>;
};

/**
 * One sidebar item. Its first tab is where the item opens; the other tabs are
 * sibling pages shown as a tab strip under the page title (#765). Never more
 * than five tabs.
 */
export type AdminNavSection = { key: string; labelKey: string; tabs: AdminNavTab[] };

export type AdminNavGroup = { key: string; titleKey?: string; sections: AdminNavSection[] };

const section = (key: string, labelKey: string, ...tabs: AdminNavTab[]): AdminNavSection => ({
  key,
  labelKey,
  tabs,
});
const tab = (to: string, labelKey: string): AdminNavTab => ({ to, labelKey });
const queueTab = (queue: string, labelKey: string): AdminNavTab => ({
  to: "/admin/providers",
  search: { queue },
  labelKey,
});

/**
 * Six task-based groups. Everything that waits for a decision is in one group,
 * and the whole list fits the sidebar without scrolling inside it.
 */
export const ADMIN_NAV: AdminNavGroup[] = [
  {
    key: "today",
    sections: [
      section("today", "adminNav.today", { to: "/admin", labelKey: "adminNav.today", exact: true }),
    ],
  },
  {
    key: "decide",
    titleKey: "adminNav.group.decide",
    sections: [
      section(
        "join",
        "adminNav.section.join",
        tab("/admin/providers", "adminNav.joinApplications"),
        tab("/admin/service-requests", "adminNav.serviceRequests"),
        tab("/admin/price-change-requests", "adminNav.priceChangeRequests"),
      ),
      section("payments", "adminNav.payments", tab("/admin/payments", "adminNav.payments")),
      section(
        "complaints",
        "adminNav.section.complaints",
        tab("/admin/cases", "adminNav.cases"),
        tab("/admin/online-lesson-issues", "adminNav.onlineLessonIssues"),
        tab("/admin/reports-ugc", "adminNav.reportsUgc"),
      ),
    ],
  },
  {
    key: "work",
    titleKey: "adminNav.group.work",
    sections: [
      section("bookings", "adminNav.bookings", tab("/admin/bookings", "adminNav.bookings")),
      section(
        "providers",
        "adminNav.section.providers",
        { to: "/admin/providers", search: { view: "all" }, labelKey: "adminNav.allProviders" },
        tab("/admin/documents-expiring", "adminNav.documentsExpiring"),
        // Work from providers already on Famy, each tab with its own count (never in «طلبات الانضمام»).
        queueTab("pending_documents", "adminNav.pendingDocuments"),
        queueTab("pending_teaching_groups", "adminNav.pendingTeachingGroups"),
        queueTab("pending_certificates", "adminNav.pendingCertificates"),
      ),
      section(
        "customers",
        "adminNav.customers",
        tab("/admin/customers", "adminNav.customers"),
        tab("/admin/student-links", "adminNav.studentLinks"),
      ),
    ],
  },
  {
    key: "money",
    titleKey: "adminNav.group.money",
    sections: [
      section(
        "finance",
        "adminNav.finance",
        tab("/admin/finance", "adminNav.providerAccounts"),
        tab("/admin/reports", "adminNav.reportsGeneral"),
        tab("/admin/reports/online", "adminNav.onlineReports"),
        tab("/admin/performance", "adminNav.performance"),
      ),
      section("wallets", "adminNav.wallets", tab("/admin/wallets", "adminNav.wallets")),
    ],
  },
  {
    key: "growth",
    titleKey: "adminNav.group.growth",
    sections: [
      section(
        "leads",
        "adminNav.demand",
        tab("/admin/area-requests", "adminNav.areaRequests"),
        tab("/admin/tutor-demand", "adminNav.tutorDemand"),
      ),
      section(
        "outreach",
        "adminNav.section.outreach",
        tab("/admin/notifications", "adminNav.notifications"),
        tab("/admin/promo-codes", "adminNav.promoCodes"),
      ),
    ],
  },
  {
    key: "settings",
    titleKey: "adminNav.group.settings",
    sections: [
      section(
        "settings",
        "adminNav.section.settings",
        tab("/admin/settings", "adminNav.commission"),
        tab("/admin/services", "adminNav.services"),
        tab("/admin/zones", "adminNav.zones"),
        tab("/admin/payment-methods", "adminNav.paymentMethods"),
        tab("/admin/cancellation-reasons", "adminNav.cancellationReasons"),
      ),
      section(
        "system",
        "adminNav.section.system",
        tab("/admin/monitoring", "adminNav.monitoring"),
        tab("/admin/audit-log", "adminNav.auditLog"),
      ),
    ],
  },
];

const ALL_SECTIONS = ADMIN_NAV.flatMap((g) => g.sections);

function matchScore(tab: AdminNavTab, pathname: string, search: Record<string, unknown>) {
  const onPath = tab.exact
    ? pathname === tab.to
    : pathname === tab.to || pathname.startsWith(`${tab.to}/`);
  if (!onPath) return 0;
  const wanted = Object.entries(tab.search ?? {});
  if (!wanted.every(([key, value]) => search[key] === value)) return 0;
  // The longer path wins; on the same path, the view that names its search wins.
  return tab.to.length * 10 + wanted.length + 1;
}

/**
 * The section and tab for a location. The most specific tab wins, so
 * /admin/reports/online never lights up /admin/reports, and detail pages such
 * as /admin/providers/123 keep their list's sidebar item lit.
 */
export function findAdminNavLocation(
  pathname: string,
  search: Record<string, unknown> = {},
): { section: AdminNavSection; tab: AdminNavTab; isListPage: boolean } | null {
  let best: { section: AdminNavSection; tab: AdminNavTab; score: number } | null = null;
  for (const section of ALL_SECTIONS) {
    for (const tab of section.tabs) {
      const score = matchScore(tab, pathname, search);
      if (score > (best?.score ?? 0)) best = { section, tab, score };
    }
  }
  if (!best) return null;
  return { section: best.section, tab: best.tab, isListPage: pathname === best.tab.to };
}

/** Every page the navigation can open, for tests. */
export function allAdminNavTabs(): AdminNavTab[] {
  return ALL_SECTIONS.flatMap((s) => s.tabs);
}
