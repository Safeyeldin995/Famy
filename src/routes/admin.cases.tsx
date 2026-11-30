import { createFileRoute } from "@tanstack/react-router";
import { AdminCasesRoute } from "@/pages/admin.cases";

export const Route = createFileRoute("/admin/cases")({
  component: AdminCasesRoute,
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: string; status?: string; booking?: string } => ({
    ...(typeof search.booking === "string" ? { booking: search.booking } : {}),
    ...(typeof search.tab === "string" ? { tab: search.tab } : {}),
    ...(typeof search.status === "string" ? { status: search.status } : {}),
  }),
});
