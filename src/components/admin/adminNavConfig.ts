import type { LucideIcon } from "lucide-react";
import {
  BellRing,
  CircleDollarSign,
  ClipboardList,
  CreditCard,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  Radar,
  Settings,
  ShieldCheck,
  Tag,
  UserRound,
  Wallet,
  Layers,
} from "lucide-react";

/** One page reachable from the admin navigation. */
export type AdminNavTab = { to: string; labelKey: string; exact?: boolean };

/**
 * One sidebar item. Its first tab is where the item opens; the other tabs are
 * sibling pages shown as a tab strip under the page title (#765).
 */
export type AdminNavSection = {
  key: string;
  labelKey: string;
  icon: LucideIcon;
  tabs: AdminNavTab[];
};

export type AdminNavGroup = { key: string; titleKey?: string; sections: AdminNavSection[] };

/**
 * Six task-based groups, sixteen sidebar items (#765): everything that waits
 * for a decision is in one group, and Settings fits without scrolling.
 */
export const ADMIN_NAV: AdminNavGroup[] = [
  {
    key: "today",
    sections: [
      {
        key: "today",
        labelKey: "adminNav.today",
        icon: LayoutDashboard,
        tabs: [{ to: "/admin", labelKey: "adminNav.today", exact: true }],
      },
    ],
  },
  {
    key: "decide",
    titleKey: "adminNav.group.decide",
    sections: [
      {
        key: "providers",
        labelKey: "adminNav.section.providers",
        icon: ShieldCheck,
        tabs: [
          { to: "/admin/providers", labelKey: "adminNav.providers" },
          { to: "/admin/service-requests", labelKey: "adminNav.serviceRequests" },
          { to: "/admin/price-change-requests", labelKey: "adminNav.priceChangeRequests" },
          { to: "/admin/documents-expiring", labelKey: "adminNav.documentsExpiring" },
        ],
      },
      {
        key: "payments",
        labelKey: "adminNav.payments",
        icon: CreditCard,
        tabs: [{ to: "/admin/payments", labelKey: "adminNav.payments" }],
      },
      {
        key: "complaints",
        labelKey: "adminNav.section.complaints",
        icon: LifeBuoy,
        tabs: [
          { to: "/admin/cases", labelKey: "adminNav.cases" },
          { to: "/admin/online-lesson-issues", labelKey: "adminNav.onlineLessonIssues" },
          { to: "/admin/reports-ugc", labelKey: "adminNav.reportsUgc" },
        ],
      },
    ],
  },
  {
    key: "work",
    titleKey: "adminNav.group.work",
    sections: [
      {
        key: "bookings",
        labelKey: "adminNav.bookings",
        icon: ClipboardList,
        tabs: [{ to: "/admin/bookings", labelKey: "adminNav.bookings" }],
      },
      {
        key: "customers",
        labelKey: "adminNav.customers",
        icon: UserRound,
        tabs: [
          { to: "/admin/customers", labelKey: "adminNav.customers" },
          { to: "/admin/student-links", labelKey: "adminNav.studentLinks" },
        ],
      },
    ],
  },
  {
    key: "money",
    titleKey: "adminNav.group.money",
    sections: [
      {
        key: "finance",
        labelKey: "adminNav.finance",
        icon: CircleDollarSign,
        tabs: [{ to: "/admin/finance", labelKey: "adminNav.finance" }],
      },
      {
        key: "wallets",
        labelKey: "adminNav.wallets",
        icon: Wallet,
        tabs: [{ to: "/admin/wallets", labelKey: "adminNav.wallets" }],
      },
      {
        key: "reports",
        labelKey: "adminNav.reports",
        icon: FileText,
        tabs: [
          { to: "/admin/reports", labelKey: "adminNav.reportsGeneral" },
          { to: "/admin/reports/online", labelKey: "adminNav.onlineReports" },
          { to: "/admin/performance", labelKey: "adminNav.performance" },
        ],
      },
    ],
  },
  {
    key: "growth",
    titleKey: "adminNav.group.growth",
    sections: [
      {
        key: "leads",
        labelKey: "adminNav.appLeads",
        icon: BellRing,
        tabs: [
          { to: "/admin/app-leads", labelKey: "adminNav.appLeadsTab" },
          { to: "/admin/area-requests", labelKey: "adminNav.areaRequests" },
          { to: "/admin/tutor-demand", labelKey: "adminNav.tutorDemand" },
        ],
      },
      {
        key: "notifications",
        labelKey: "adminNav.notifications",
        icon: Megaphone,
        tabs: [{ to: "/admin/notifications", labelKey: "adminNav.notifications" }],
      },
      {
        key: "promo",
        labelKey: "adminNav.promoCodes",
        icon: Tag,
        tabs: [{ to: "/admin/promo-codes", labelKey: "adminNav.promoCodes" }],
      },
    ],
  },
  {
    key: "settings",
    titleKey: "adminNav.group.settings",
    sections: [
      {
        key: "settings",
        labelKey: "adminNav.section.settings",
        icon: Settings,
        tabs: [{ to: "/admin/settings", labelKey: "adminNav.section.settings" }],
      },
      {
        key: "catalog",
        labelKey: "adminNav.section.catalog",
        icon: Layers,
        tabs: [
          { to: "/admin/services", labelKey: "adminNav.services" },
          { to: "/admin/zones", labelKey: "adminNav.zones" },
        ],
      },
      {
        key: "paymentSetup",
        labelKey: "adminNav.section.paymentSetup",
        icon: CreditCard,
        tabs: [
          { to: "/admin/payment-methods", labelKey: "adminNav.paymentMethods" },
          { to: "/admin/cancellation-reasons", labelKey: "adminNav.cancellationReasons" },
        ],
      },
      {
        key: "system",
        labelKey: "adminNav.section.system",
        icon: Radar,
        tabs: [
          { to: "/admin/monitoring", labelKey: "adminNav.monitoring" },
          { to: "/admin/audit-log", labelKey: "adminNav.auditLog" },
        ],
      },
    ],
  },
];

const ALL_SECTIONS = ADMIN_NAV.flatMap((g) => g.sections);

function tabMatches(tab: AdminNavTab, pathname: string) {
  if (tab.exact) return pathname === tab.to;
  return pathname === tab.to || pathname.startsWith(`${tab.to}/`);
}

/**
 * The section and tab for a pathname. The most specific tab wins, so
 * /admin/reports/online never lights up /admin/reports, and detail pages such
 * as /admin/providers/123 keep their list's sidebar item lit.
 */
export function findAdminNavLocation(pathname: string): {
  section: AdminNavSection;
  tab: AdminNavTab;
  isListPage: boolean;
} | null {
  let best: { section: AdminNavSection; tab: AdminNavTab } | null = null;
  for (const section of ALL_SECTIONS) {
    for (const tab of section.tabs) {
      if (!tabMatches(tab, pathname)) continue;
      if (!best || tab.to.length > best.tab.to.length) best = { section, tab };
    }
  }
  if (!best) return null;
  return { ...best, isListPage: pathname === best.tab.to };
}

/** Every page the navigation can open, for tests and the preview index. */
export function allAdminNavTabs(): AdminNavTab[] {
  return ALL_SECTIONS.flatMap((s) => s.tabs);
}
