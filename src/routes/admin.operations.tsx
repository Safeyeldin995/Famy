import { createFileRoute, redirect } from "@tanstack/react-router";

// The old operations page duplicated «النهارده» (#781). Keep old links working.
export const Route = createFileRoute("/admin/operations")({
  beforeLoad: () => {
    throw redirect({ to: "/admin" });
  },
});
