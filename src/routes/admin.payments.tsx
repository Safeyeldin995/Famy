import { createFileRoute } from "@tanstack/react-router";
import { parseAdminPaymentsSearch } from "@/pages/admin.payments.search";
import { AdminPaymentsRoute } from "@/pages/admin.payments";

export const Route = createFileRoute("/admin/payments")({
  component: AdminPaymentsRoute,
  validateSearch: parseAdminPaymentsSearch,
});
