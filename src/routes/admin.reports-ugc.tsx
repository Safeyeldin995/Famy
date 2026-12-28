import { createFileRoute } from "@tanstack/react-router";
import { AdminReportsUgc } from "@/pages/admin.reports-ugc";
import { parseAdminReportsUgcSearch } from "@/pages/admin.reports-ugc.search";

export const Route = createFileRoute("/admin/reports-ugc")({
  validateSearch: parseAdminReportsUgcSearch,
  component: AdminReportsUgc,
});
