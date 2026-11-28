import { createFileRoute, redirect } from "@tanstack/react-router";

// Campaigns now live in «الإشعارات», tab «إشعار جماعي». Keep old links working.
export const Route = createFileRoute("/admin/campaigns")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/notifications", search: { tab: "broadcast" } });
  },
});
