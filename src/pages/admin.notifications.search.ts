import type { NotificationChannel } from "@/lib/db/admin-notification-queries";

export type AdminNotificationsTab = "log" | "broadcast" | "setup";
export const ADMIN_NOTIFICATIONS_TABS: AdminNotificationsTab[] = ["log", "broadcast", "setup"];
export const ADMIN_NOTIFICATION_CHANNELS: NotificationChannel[] = ["push", "email", "in_app"];
export const ADMIN_NOTIFICATION_STATUSES = [
  "failures",
  "sent",
  "no_device",
  "no_email",
  "not_configured",
  "opted_out",
  "queued",
];

export type AdminNotificationsSearch = {
  tab: AdminNotificationsTab;
  status?: string;
  channel?: NotificationChannel;
  days?: number;
};

export function parseAdminNotificationsSearch(
  search: Record<string, unknown>,
): AdminNotificationsSearch {
  const tab =
    typeof search.tab === "string" &&
    ADMIN_NOTIFICATIONS_TABS.includes(search.tab as AdminNotificationsTab)
      ? (search.tab as AdminNotificationsTab)
      : "log";
  const channel =
    typeof search.channel === "string" &&
    ADMIN_NOTIFICATION_CHANNELS.includes(search.channel as NotificationChannel)
      ? (search.channel as NotificationChannel)
      : undefined;
  const status =
    typeof search.status === "string" && ADMIN_NOTIFICATION_STATUSES.includes(search.status)
      ? search.status
      : undefined;
  const daysRaw = Number(search.days);
  const days = Number.isInteger(daysRaw) && daysRaw > 0 && daysRaw <= 90 ? daysRaw : undefined;
  return {
    tab,
    ...(channel ? { channel } : {}),
    ...(status ? { status } : {}),
    ...(days ? { days } : {}),
  };
}
