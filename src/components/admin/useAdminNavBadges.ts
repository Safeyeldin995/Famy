import {
  adminNavBadgeCount,
  adminNavBadgeRoute,
  type AdminNavBadgeExtras,
} from "@/lib/admin/adminNavBadges";
import type { AdminWorkQueueKey } from "@/lib/db/admin-work-queue";
import type { AdminNavSection, AdminNavTab } from "./adminNavConfig";

export type AdminNavBadges = {
  tab: (tab: AdminNavTab) => number;
  section: (section: AdminNavSection) => number;
};

/**
 * Sidebar and tab counts. A queue tab (`search.queue`) has its queue's count; any
 * other view of a route (`search`) has none of its own.
 */
export function useAdminNavBadges(
  queue: Record<AdminWorkQueueKey, number> | undefined,
  studentParentFlags: number,
  pendingCertificates = 0,
): AdminNavBadges {
  // Finance (providers at the cash limit) is counted by admin_work_queue_counts();
  // only the student-link flags and the certificate list come from elsewhere.
  const extras: AdminNavBadgeExtras = { studentParentFlags, pendingCertificates };
  const tab = (item: AdminNavTab) => {
    const route = adminNavBadgeRoute(item);
    return queue && route ? adminNavBadgeCount(route, queue, extras) : 0;
  };
  return {
    tab,
    section: (section) => section.tabs.reduce((sum, item) => sum + tab(item), 0),
  };
}
