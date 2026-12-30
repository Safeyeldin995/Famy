import type { ServiceDeliveryMode } from "@/lib/online/serviceMode";
import type { TeachingCapabilityOption } from "./teachingCapabilities";

export type CapabilitySessionPriceInput = {
  sessionPrice: number;
  onlineSessionPrice?: number | null;
};

/** Whole-session EGP price for a capability in the given delivery mode (matches create_booking). */
export function capabilitySessionPrice(
  cap: CapabilitySessionPriceInput,
  mode: ServiceDeliveryMode,
): number {
  const atHome = Number(cap.sessionPrice);
  if (mode !== "online") return atHome;
  const online = cap.onlineSessionPrice;
  if (online == null) return atHome;
  const n = Number(online);
  return Number.isFinite(n) && n > 0 ? n : atHome;
}

export function capabilitySessionPriceFromOption(
  cap: Pick<TeachingCapabilityOption, "price" | "onlineSessionPrice">,
  mode: ServiceDeliveryMode,
): number {
  return capabilitySessionPrice(
    { sessionPrice: cap.price, onlineSessionPrice: cap.onlineSessionPrice },
    mode,
  );
}

/** Quote / display input with mode-correct session price. */
export function capabilityForBookingQuote(
  cap: Pick<TeachingCapabilityOption, "durationMin" | "price" | "onlineSessionPrice">,
  mode: ServiceDeliveryMode,
): { durationMin: number; price: number } {
  return {
    durationMin: cap.durationMin,
    price: capabilitySessionPriceFromOption(cap, mode),
  };
}

export function teachingCapabilitiesForMode<T extends TeachingCapabilityOption>(
  caps: readonly T[],
  mode: ServiceDeliveryMode,
): T[] {
  return caps.map((cap) => ({
    ...cap,
    price: capabilitySessionPriceFromOption(cap, mode),
  }));
}