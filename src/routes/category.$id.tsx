import { createFileRoute } from "@tanstack/react-router";
import { CategoryPage } from "@/pages/category.id";

export function categorySearchFilter(search: Record<string, unknown>): {
  mode?: "online";
} {
  return search.mode === "online" ? { mode: "online" } : {};
}

export const Route = createFileRoute("/category/$id")({
  validateSearch: categorySearchFilter,
  component: CategoryPage,
});
