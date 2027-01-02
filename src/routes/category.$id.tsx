import { createFileRoute } from "@tanstack/react-router";
import { parseCategoryDeliverySearch } from "@/lib/catalog/categoryDeliveryMode";
import { CategoryPage } from "@/pages/category.id";

export const Route = createFileRoute("/category/$id")({
  validateSearch: (search: Record<string, unknown>) => ({
    mode: parseCategoryDeliverySearch(search.mode),
    serviceId: typeof search.serviceId === "string" ? search.serviceId : undefined,
  }),
  component: CategoryPage,
});
