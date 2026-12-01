import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/preview/admin/operations")({
  beforeLoad: () => {
    throw redirect({ to: "/preview/admin" });
  },
});
