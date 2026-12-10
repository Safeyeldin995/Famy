import { createFileRoute, Outlet } from "@tanstack/react-router";
import { requireOnlineWebSession } from "@/lib/web/onlineWebSession";

export const Route = createFileRoute("/online/lessons/$bookingId")({
  validateSearch: (
    search: Record<string, unknown> = {},
  ): { paymob_return: "1" | undefined; paymob_failed?: "1" } => {
    const paymobReturn =
      search.paymob_return === "1" || search.paymob_return === 1 ? ("1" as const) : undefined;
    // Paymob appends `success=false` (and `pending=true` while the bank still decides).
    const declined =
      paymobReturn === "1" &&
      String(search.success) === "false" &&
      String(search.pending) !== "true";
    return declined ? { paymob_return: paymobReturn, paymob_failed: "1" } : { paymob_return: paymobReturn };
  },
  beforeLoad: async ({ location }) => {
    await requireOnlineWebSession(location.href);
  },
  component: () => <Outlet />,
});