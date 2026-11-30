import { createFileRoute } from "@tanstack/react-router";
import { AdminProviderRoute } from "@/pages/admin.provider.id";

export const Route = createFileRoute("/admin/provider/$id")({ component: AdminProviderRoute });
