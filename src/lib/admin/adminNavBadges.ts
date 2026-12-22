import type { AdminWorkQueueKey } from "@/lib/db/admin-work-queue";

/** Routes that show a pending-count badge in the admin sidebar. */
export type AdminNavBadgeKey = AdminWorkQueueKey | "providers_at_cash_limit";

export const ADMIN_NAV_BADGE_ROUTES: Record<string, readonly AdminNavBadgeKey[]> = {
  "/admin/providers": [
    "new_applications",
    "resubmitted_applications",
    // pending_services is the same work as new_service_requests (its own nav item), so it is not added here.
    "pending_teaching_groups",
    "pending_documents",
    "pending_certificates",
  ],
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
  "/admin/reports-ugc": ["ugc_reports"],
};

/**
 * Counts that are not in `admin_work_queue_counts()`. The finance badge
 * (providers at the cash limit) comes from the work queue. Pending settlements have no
 * list, so they are not counted.
 */
export type AdminNavBadgeExtras = {
  studentParentFlags: number;
};

export function adminNavBadgeUrgentCount(
  route: string,
  queue: Record<AdminWorkQueueKey, number>,
): number {
  if (route === "/admin/providers") return queue.applications_over_sla ?? 0;
  if (route === "/admin/documents-expiring") return queue.documents_expiring_soon ?? 0;
  return 0;
}

export function adminNavBadgeCount(
  route: string,
  queue: Record<AdminWorkQueueKey, number>,
  extras: AdminNavBadgeExtras,
): number {
  if (route === "/admin/student-links") return extras.studentParentFlags;
  const keys = ADMIN_NAV_BADGE_ROUTES[route];
  if (!keys?.length) return 0;
  return keys.reduce((sum, key) => sum + (queue[key] ?? 0), 0);
}