export type ProviderOfferingMode = "in_person" | "online" | "both";

const OFFERING_MODES: ProviderOfferingMode[] = ["in_person", "online", "both"];

export function normalizeOfferingMode(raw: unknown): ProviderOfferingMode {
  if (typeof raw === "string" && OFFERING_MODES.includes(raw as ProviderOfferingMode)) {
    return raw as ProviderOfferingMode;
  }
  return "in_person";
}

export function offeringModeAllowsOnline(mode: ProviderOfferingMode | string | null | undefined): boolean {
  return mode === "online" || mode === "both";
}

export function offeringModeAllowsInPerson(
  mode: ProviderOfferingMode | string | null | undefined,
): boolean {
  return mode === "in_person" || mode === "both";
}

/** UI: only in-person stays selectable when online is not allowed. */
export function isOfferingModeOptionDisabled(
  mode: ProviderOfferingMode,
  canEnableOnline: boolean,
): boolean {
  return !canEnableOnline && mode !== "in_person";
}

export function isOfferingModeSaveAllowed(
  mode: ProviderOfferingMode,
  canEnableOnline: boolean,
): boolean {
  return canEnableOnline || mode === "in_person";
}

type OnlineReadyServiceRow = {
  status?: string | null;
  service?: {
    is_active?: boolean | null;
    online_allowed?: boolean | null;
    category?: { is_active?: boolean | null; online_allowed?: boolean | null } | null;
  } | null;
};

/**
 * An approved provider service that can be booked online right now: the service
 * and its section allow online lessons and are switched on (#685). Music is at
 * home only and school tutoring is off, so neither gets an online price.
 */
export function isOnlineReadyProviderService(row: OnlineReadyServiceRow): boolean {
  const service = row.service;
  const category = service?.category;
  return (
    row.status === "approved" &&
    !!service?.online_allowed &&
    service.is_active !== false &&
    !!category?.online_allowed &&
    category.is_active !== false
  );
}
