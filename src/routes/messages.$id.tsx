import { createFileRoute } from "@tanstack/react-router";
import { Chat } from "@/pages/messages.id";

export const Route = createFileRoute("/messages/$id")({ component: Chat });
