import { createFileRoute } from "@tanstack/react-router";
import { Forgot } from "@/pages/auth.forgot";

export const Route = createFileRoute("/preview/forgot")({
  component: () => <Forgot previewMode />,
});
