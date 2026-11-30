import { createFileRoute } from "@tanstack/react-router";
import { Forgot } from "@/pages/auth.forgot";

export const Route = createFileRoute("/auth/forgot")({ component: Forgot });
