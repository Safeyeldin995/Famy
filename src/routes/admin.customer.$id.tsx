import { createFileRoute } from "@tanstack/react-router";
import { AdminCustomerRoute } from "@/pages/admin.customer.id";

export const Route = createFileRoute("/admin/customer/$id")({ component: AdminCustomerRoute });
