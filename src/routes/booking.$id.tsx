import { createFileRoute } from "@tanstack/react-router";
import { BookingDetail } from "@/pages/booking.id";

export const Route = createFileRoute("/booking/$id")({
  component: BookingDetail,
});
