import { createFileRoute } from "@tanstack/react-router";
import { AdminReportsUgc } from "@/pages/admin.reports-ugc";

export const Route = createFileRoute("/admin/reports-ugc")({ component: AdminReportsUgc });
