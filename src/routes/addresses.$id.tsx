import { createFileRoute } from "@tanstack/react-router";
import { EditAddressRoute } from "@/pages/addresses.id";

export const Route = createFileRoute("/addresses/$id")({ component: EditAddressRoute });
