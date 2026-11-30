import { createFileRoute } from "@tanstack/react-router";
import { ProBookingDetailRoute } from "@/pages/pro.booking.id";

export const Route = createFileRoute("/pro/booking/$id")({ component: ProBookingDetailRoute });
