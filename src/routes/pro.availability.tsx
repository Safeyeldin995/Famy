import { createFileRoute } from "@tanstack/react-router";
import { AvailabilityPage } from "@/pages/pro.availability";

export const Route = createFileRoute("/pro/availability")({ component: AvailabilityPage });
