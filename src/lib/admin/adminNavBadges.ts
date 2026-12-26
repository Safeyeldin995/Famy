import type { AdminWorkQueueKey } from "@/lib/db/admin-work-queue";

/** Routes that show a pending-count badge in the admin sidebar. */
export type AdminNavBadgeKey = AdminWorkQueueKey | "providers_at_cash_limit";

export const ADMIN_NAV_BADGE_ROUTES: Record<string, readonly AdminNavBadgeKey[]> = {
  // «طلبات الانضمام»: applications only. pending_services is the same work as
  // new_service_requests (its own tab). Documents, subject groups and certificates
  // of providers have their own tabs under «مقدمو الخدمة», each with its own count.
  "/admin/providers": ["new_applications", "resubmitted_applications"],
  "/admin/providers?queue=pending_documents": ["pending_documents"],
  "/admin/providers?queue=pending_teaching_groups": ["pending_teaching_groups"],
  "/admin/documents-expiring": ["documents_expiring_soon"],
  "/admin/service-requests": ["new_service_requests"],
  "/admin/price-change-requests": ["price_change_requests"],
  "/admin/bookings": [
    "bookings_needing_action",
    "bookings_lifecycle_attention",
    "online_session_reviews",
  ],
  "/admin/cases": ["open_cases"],
  "/admin/payments": ["payments_pending_review"],
  "/admin/finance": ["providers_at_cash_limit"],
  "/admin/online-lesson-issues": ["online_lesson_issue_reports"],
  "/admin/reports-ugc": ["ugc_reports", "provider_incidents"],
};

/**
 * Counts that are not in `admin_work_queue_counts()`. The finance badge
 * (providers at the cash limit) comes from the work queue. Pending settlements have no
 * list, so they are not counted. Certificates leave out applications in review
 * (counted in «طلبات الانضمام»), so they are counted from their list.
 */
export type AdminNavBadgeExtras = {
  studentParentFlags: number;
  pendingCertificates: number;
};

/** The badge key of a nav tab: its route, or its route and work queue for a queue tab. */
export function adminNavBadgeRoute(tab: { to: string; search?: Record<string, string> }) {
  const keys = Object.keys(tab.search ?? {});
  if (keys.length === 0) return tab.to;
  // Other views of a route (?view=all) have no count of their own.
  return keys.length === 1 && tab.search?.queue ? `${tab.to}?queue=${tab.search.queue}` : null;
}

export function adminNavBadgeCount(
  route: string,
  queue: Record<AdminWorkQueueKey, number>,
  extras: AdminNavBadgeExtras,
): number {
  if (route === "/admin/student-links") return extras.studentParentFlags;
  if (route === "/admin/providers?queue=pending_certificates") return extras.pendingCertificates;
  const keys = ADMIN_NAV_BADGE_ROUTES[route];
  if (!keys?.length) return 0;
  return keys.reduce((sum, key) => sum + (queue[key] ?? 0), 0);
}