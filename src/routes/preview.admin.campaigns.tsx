import { createFileRoute } from "@tanstack/react-router";
import { AdminNotifications } from "@/pages/admin.notifications";

export const Route = createFileRoute("/preview/admin/campaigns")({
  component: () => <AdminNotifications search={{ tab: "broadcast" }} />,
});
