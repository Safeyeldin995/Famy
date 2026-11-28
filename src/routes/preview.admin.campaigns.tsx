import { createFileRoute } from "@tanstack/react-router";
import { AdminNotifications } from "./admin.notifications";

export const Route = createFileRoute("/preview/admin/campaigns")({
  component: () => <AdminNotifications search={{ tab: "broadcast" }} />,
});
