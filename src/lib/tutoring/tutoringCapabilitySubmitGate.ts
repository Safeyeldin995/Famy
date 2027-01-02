import type { ServiceDeliveryMode } from "../online/serviceMode";
import { capabilitySessionPriceFromOption } from "./capabilitySessionPrice";
import type { TeachingCapabilityOption } from "./teachingCapabilities";

export type TutoringCapabilitySubmitBlockReason =
  | "load_failed"
  | "capability_unavailable"
  | "session_price_changed";

export type TutoringCapabilitySubmitGateResult =
  | { ok: true; capability: TeachingCapabilityOption }
  | {
      ok: false;
      reason: TutoringCapabilitySubmitBlockReason;
      /** Present when the capability still exists but something else blocked submit. */
      capability?: TeachingCapabilityOption;
    };

type RefetchOutcome = {
  isError: boolean;
  data?: readonly TeachingCapabilityOption[] | null;
};

export function gateTutoringCapabilityRefreshBeforeSubmit(
  refetch: RefetchOutcome,
  capabilityId: string,
  previous: TeachingCapabilityOption,
  mode: ServiceDeliveryMode,
  eligibleCaps: (
    caps: readonly TeachingCapabilityOption[],
  ) => readonly TeachingCapabilityOption[],
): TutoringCapabilitySubmitGateResult {
  if (refetch.isError) return { ok: false, reason: "load_failed" };
  const freshCap = eligibleCaps(refetch.data ?? []).find((row) => row.id === capabilityId);
  if (!freshCap) return { ok: false, reason: "capability_unavailable" };
  if (
    capabilitySessionPriceFromOption(freshCap, mode) !==
    capabilitySessionPriceFromOption(previous, mode)
  ) {
    return { ok: false, reason: "session_price_changed", capability: freshCap };
  }
  return { ok: true, capability: freshCap };
}

/** Minimum whole-session EGP for a service (or all caps) in the given delivery mode. */
export function minTeachingSessionPrice(
  caps: readonly Pick<TeachingCapabilityOption, "serviceId" | "price" | "onlineSessionPrice">[],
  mode: ServiceDeliveryMode,
  serviceId?: string,
): number | null {
  const rows = serviceId ? caps.filter((cap) => cap.serviceId === serviceId) : caps;
  return minTeachingSessionPriceForServices(rows, mode);
}

export function minTeachingSessionPriceForServices(
  caps: readonly Pick<TeachingCapabilityOption, "serviceId" | "price" | "onlineSessionPrice">[],
  mode: ServiceDeliveryMode,
  serviceIds?: ReadonlySet<string>,
): number | null {
  const rows = serviceIds ? caps.filter((cap) => serviceIds.has(cap.serviceId)) : caps;
  const prices = rows
    .map((cap) => capabilitySessionPriceFromOption(cap, mode))
    .filter((price) => Number.isFinite(price) && price > 0);
  return prices.length ? Math.min(...prices) : null;
}