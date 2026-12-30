export type ProviderBookingDockInput = {
  status: string;
  isOnline: boolean;
};

/** Whether the provider booking screen should render a footer strip at all. */
export function providerBookingDockHasContent(input: ProviderBookingDockInput): boolean {
  const { status, isOnline } = input;

  if (status === "pending") return true;
  if (status === "confirmed") return true;
  if (status === "in_progress" || status === "completion_requested") return true;
  if (["completed", "cancelled", "no_show", "disputed"].includes(status)) return true;

  if (status === "on_the_way" && !isOnline) return true;
  if (status === "arrived" && !isOnline) return true;
  if (status === "arrival_confirmed" && !isOnline) return true;

  return false;
}
