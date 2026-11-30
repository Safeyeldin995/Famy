import { createFileRoute } from "@tanstack/react-router";
import { AdminServices } from "@/pages/admin.services";

export const Route = createFileRoute("/admin/services")({ component: AdminServices });
