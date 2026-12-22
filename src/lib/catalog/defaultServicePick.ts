/** The service the category page picked on its own, and for which area. */
export type AutoServicePick = { key: string; id: string };

/**
 * Whether the category page should (re)pick its default service now. It waits for
 * auth, for a guest's area and for that area's providers, and picks again when the
 * area changes, unless the visitor chose a service themselves.
 */
export function shouldAutoPickDefaultService(input: {
  authLoading: boolean;
  isGuest: boolean;
  guestZoneId: string | null;
  servicesReady: boolean;
  offeredSettled: boolean;
  offeredFetching: boolean;
  serviceId: string;
  autoPick: AutoServicePick | null;
}): boolean {
  if (input.authLoading) return false;
  if (input.isGuest && !input.guestZoneId) return false;
  if (!input.servicesReady || !input.offeredSettled || input.offeredFetching) return false;
  if (!input.serviceId) return true;
  const key = defaultServicePickKey(input.isGuest, input.guestZoneId);
  return input.autoPick?.id === input.serviceId && input.autoPick.key !== key;
}

export function defaultServicePickKey(isGuest: boolean, guestZoneId: string | null): string {
  return isGuest ? `zone:${guestZoneId ?? ""}` : "customer";
}
