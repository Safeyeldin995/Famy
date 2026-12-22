import { adminNavBadgeCount, type AdminNavBadgeExtras } from "@/lib/admin/adminNavBadges";
import type { AdminWorkQueueKey } from "@/lib/db/admin-work-queue";
import type { AdminNavSection, AdminNavTab } from "./adminNavConfig";

export type AdminNavBadges = {
  tab: (tab: AdminNavTab) => number;
  section: (section: AdminNavSection) => number;
};

/** Sidebar and tab counts. A tab that is another view of a route (`search`) has none of its own. */
export function useAdminNavBadges(
  queue: Record<AdminWorkQueueKey, number> | undefined,
  studentParentFlags: number,
): AdminNavBadges {
  // Finance (providers at the cash limit) is counted by admin_work_queue_counts();
  // only the student-link flags come from elsewhere.
  const extras: AdminNavBadgeExtras = { studentParentFlags };
  const tab = (item: AdminNavTab) =>
    queue && !item.search ? adminNavBadgeCount(item.to, queue, extras) : 0;
  return {
    tab,
    section: (section) => section.tabs.reduce((sum, item) => sum + tab(item), 0),
  };
}
