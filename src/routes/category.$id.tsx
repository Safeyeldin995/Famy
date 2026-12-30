import { createFileRoute } from "@tanstack/react-router";
import { CategoryPage } from "@/pages/category.id";

export const Route = createFileRoute("/category/$id")({ component: CategoryPage });
