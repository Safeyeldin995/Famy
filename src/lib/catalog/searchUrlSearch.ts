import type { ServiceDeliveryMode } from "@/lib/online/serviceMode";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import {
  serviceMatchesSearchContext,
  teachingDoorForServiceSlug,
} from "@/lib/catalog/searchServiceScope";
import type { SearchServiceFilter } from "@/lib/catalog/searchServiceScope";

export type CustomerSearchParams = {
  serviceId?: string;
  mode?: ServiceDeliveryMode;
  door?: string;
};

type MarketplaceServiceRow = { id: string; slug?: string };

export function teachingDoorFromSearch(door?: string): string | null {
  if (door && isTutoringCategorySlug(door)) return door;
  return null;
}

export function scopeForSearchParams(
  prev: CustomerSearchParams,
  chipFilter: SearchServiceFilter,
): { filter: SearchServiceFilter; teachingDoor: string | null } {
  const teachingDoor = teachingDoorFromSearch(prev.door);
  if (teachingDoor) return { filter: "tutoring", teachingDoor };
  if (chipFilter === "tutoring") return { filter: "tutoring", teachingDoor: null };
  return { filter: chipFilter, teachingDoor: null };
}

export function resolveKeptServiceId(
  serviceId: string | undefined,
  scope: { filter: SearchServiceFilter; teachingDoor: string | null },
  services: MarketplaceServiceRow[] | undefined,
): string | undefined {
  if (!serviceId) return undefined;
  if (!services?.length) return serviceId;
  const svc = services.find((s) => s.id === serviceId);
  if (!svc?.slug) return serviceId;
  return serviceMatchesSearchContext({ serviceSlug: svc.slug, ...scope }) ? serviceId : undefined;
}

/** Mode change: keep door/mode from prev; drop serviceId when it no longer fits. */
function withOptionalServiceId(
  base: CustomerSearchParams,
  kept: string | undefined,
): CustomerSearchParams {
  if (kept) return { ...base, serviceId: kept };
  const { serviceId: _drop, ...rest } = base;
  return rest;
}

export function patchSearchDeliveryMode(
  prev: CustomerSearchParams,
  mode: ServiceDeliveryMode,
  services: MarketplaceServiceRow[] | undefined,
): CustomerSearchParams {
  const scope = scopeForSearchParams(prev, "tutoring");
  const kept = resolveKeptServiceId(prev.serviceId, scope, services);
  return withOptionalServiceId({ ...prev, mode }, kept);
}

/** Teaching door chip: update door and drop incompatible serviceId in the same write. */
export function patchSearchTeachingDoor(
  prev: CustomerSearchParams,
  door: string,
  services: MarketplaceServiceRow[] | undefined,
): CustomerSearchParams {
  const kept = resolveKeptServiceId(prev.serviceId, { filter: "tutoring", teachingDoor: door }, services);
  return withOptionalServiceId({ ...prev, door }, kept);
}

export function patchSearchClearTeachingDoor(
  prev: CustomerSearchParams,
  services: MarketplaceServiceRow[] | undefined,
): CustomerSearchParams {
  const { door: _door, ...rest } = prev;
  const kept = resolveKeptServiceId(prev.serviceId, { filter: "tutoring", teachingDoor: null }, services);
  return withOptionalServiceId(rest, kept);
}

export function patchSearchServiceId(
  prev: CustomerSearchParams,
  serviceId: string,
  services: MarketplaceServiceRow[] | undefined,
): CustomerSearchParams {
  if (!serviceId) {
    const { serviceId: _s, ...rest } = prev;
    return rest;
  }
  const svc = services?.find((s) => s.id === serviceId);
  const doorFromService = svc?.slug ? teachingDoorForServiceSlug(svc.slug) : null;
  return {
    ...prev,
    serviceId,
    door: doorFromService ?? prev.door,
  };
}

export function patchSearchStripInvalidServiceId(
  prev: CustomerSearchParams,
  services: MarketplaceServiceRow[] | undefined,
): CustomerSearchParams | null {
  if (!prev.serviceId || !services?.length) return null;
  const scope = scopeForSearchParams(prev, "all");
  const kept = resolveKeptServiceId(prev.serviceId, scope, services);
  if (kept === prev.serviceId) return null;
  return withOptionalServiceId(prev, kept);
}