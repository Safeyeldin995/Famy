import { createFileRoute } from "@tanstack/react-router";
import { AdminNotifications, Route as AdminRoute } from "./admin.notifications";

export const Route = createFileRoute("/preview/admin/notifications")({
  validateSearch: AdminRoute.options.validateSearch!,
  component: PreviewAdminNotifications,
});

function PreviewAdminNotifications() {
  return <AdminNotifications search={Route.useSearch()} />;
}
