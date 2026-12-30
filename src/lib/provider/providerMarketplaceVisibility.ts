import {
  normalizeOfferingMode,
  offeringModeAllowsInPerson,
  offeringModeAllowsOnline,
  type ProviderOfferingMode,
} from "@/lib/online/offeringMode";

export type MarketplaceEligibilityRpcRow = {
  service_id: string;
  service_mode?: string | null;
  is_eligible: boolean;
  failure_reasons?: string[] | null;
  service_name_ar?: string | null;
  service_name_en?: string | null;
};

export type ProviderBookableSummary = {
  /** Distinct services visible in at least one offered mode. */
  visibleServiceCount: number;
  /** At least one service can be booked in an offered mode. */
  bookable: boolean;
  /** Offers both delivery modes but at least one service is only eligible online. */
  partialOnlineOnly: boolean;
  headlineKey:
    | "proHome.notVisibleTitle"
    | "proHome.visibleTitle"
    | "proHome.visibleTitleOnline";
};

export function offeredServiceModes(
  offeringMode: string | null | undefined,
): Array<"online" | "in_person"> {
  const mode = normalizeOfferingMode(offeringMode);
  const modes: Array<"online" | "in_person"> = [];
  if (offeringModeAllowsOnline(mode)) modes.push("online");
  if (offeringModeAllowsInPerson(mode)) modes.push("in_person");
  return modes;
}

function rowMode(row: MarketplaceEligibilityRpcRow): "online" | "in_person" {
  return row.service_mode === "online" ? "online" : "in_person";
}

/** Rows for each mode the provider chose; drops checks for modes they do not offer. */
export function filterEligibilityRowsForOffering(
  rows: readonly MarketplaceEligibilityRpcRow[],
  offeringMode: string | null | undefined,
): MarketplaceEligibilityRpcRow[] {
  const allowed = new Set(offeredServiceModes(offeringMode));
  return rows.filter((row) => allowed.has(rowMode(row)));
}

type ServiceModeState = {
  service_id: string;
  service_name_ar?: string | null;
  service_name_en?: string | null;
  online?: MarketplaceEligibilityRpcRow;
  in_person?: MarketplaceEligibilityRpcRow;
};

function byService(
  rows: readonly MarketplaceEligibilityRpcRow[],
): Map<string, ServiceModeState> {
  const map = new Map<string, ServiceModeState>();
  for (const row of rows) {
    const cur =
      map.get(row.service_id) ??
      ({
        service_id: row.service_id,
        service_name_ar: row.service_name_ar,
        service_name_en: row.service_name_en,
      } satisfies ServiceModeState);
    const mode = rowMode(row);
    if (mode === "online") cur.online = row;
    else cur.in_person = row;
    map.set(row.service_id, cur);
  }
  return map;
}

/**
 * Collapses multi-mode RPC rows for provider home and admin:
 * - counts a service visible when any offered mode is eligible;
 * - keeps failing mode rows so partial «both» providers see what is missing in person.
 */
export function collapseEligibilityForDisplay(
  rows: readonly MarketplaceEligibilityRpcRow[],
  offeringMode: string | null | undefined,
): MarketplaceEligibilityRpcRow[] {
  const filtered = filterEligibilityRowsForOffering(rows, offeringMode);
  const mode = normalizeOfferingMode(offeringMode);
  const out: MarketplaceEligibilityRpcRow[] = [];
  for (const state of byService(filtered).values()) {
    const modes = offeredServiceModes(mode);
    const eligibleModes = modes.filter((m) =>
      m === "online" ? !!state.online?.is_eligible : !!state.in_person?.is_eligible,
    );
    const anyEligible = eligibleModes.length > 0;
    if (anyEligible) {
      out.push({
        service_id: state.service_id,
        service_name_ar: state.service_name_ar,
        service_name_en: state.service_name_en,
        service_mode: eligibleModes.length === 1 ? eligibleModes[0] : null,
        is_eligible: true,
        failure_reasons: [],
      });
      for (const m of modes) {
        const row = m === "online" ? state.online : state.in_person;
        if (row && !row.is_eligible) out.push(row);
      }
    } else {
      for (const m of modes) {
        const row = m === "online" ? state.online : state.in_person;
        if (row) out.push(row);
      }
    }
  }
  return out;
}

/** Shared rule for #1073 approval copy and provider home headlines. */
export function providerBookableSummary(
  rows: readonly MarketplaceEligibilityRpcRow[],
  offeringMode: string | null | undefined,
): ProviderBookableSummary {
  const mode = normalizeOfferingMode(offeringMode);
  const filtered = filterEligibilityRowsForOffering(rows, offeringMode);
  const services = byService(filtered);
  let visibleServiceCount = 0;
  let partialOnlineOnly = false;
  for (const state of services.values()) {
    const onlineOk = !!state.online?.is_eligible;
    const inPersonOk = !!state.in_person?.is_eligible;
    const any =
      (offeringModeAllowsOnline(mode) && onlineOk) ||
      (offeringModeAllowsInPerson(mode) && inPersonOk);
    if (any) visibleServiceCount += 1;
    if (mode === "both" && onlineOk && !inPersonOk) partialOnlineOnly = true;
  }
  const bookable = visibleServiceCount > 0;
  let headlineKey: ProviderBookableSummary["headlineKey"] = "proHome.notVisibleTitle";
  if (bookable) {
    headlineKey =
      partialOnlineOnly && offeringModeAllowsInPerson(mode)
        ? "proHome.visibleTitleOnline"
        : "proHome.visibleTitle";
  }
  return { visibleServiceCount, bookable, partialOnlineOnly, headlineKey };
}

export function providerBookableHeadlineKey(
  rows: readonly MarketplaceEligibilityRpcRow[],
  offeringMode: ProviderOfferingMode | string | null | undefined,
): ProviderBookableSummary["headlineKey"] {
  return providerBookableSummary(rows, offeringMode).headlineKey;
}