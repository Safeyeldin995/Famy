import { createFileRoute } from "@tanstack/react-router";
import { parseAdminNotificationsSearch } from "@/pages/admin.notifications.search";
import { AdminNotificationsRoute } from "@/pages/admin.notifications";

export const Route = createFileRoute("/admin/notifications")({
  component: AdminNotificationsRoute,
  validateSearch: parseAdminNotificationsSearch,
});
