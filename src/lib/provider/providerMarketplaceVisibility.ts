import {
  normalizeOfferingMode,
  offeringModeAllowsInPerson,
  offeringModeAllowsOnline,
  type ProviderOfferingMode,
} from "../online/offeringMode";
import {
  eligibilityReasonI18nTail,
  eligibilityReasonTailIsUnsupportedDeliveryMode,
  mapMarketplaceEligibilityFailureReason,
} from "./marketplaceEligibilityReasons";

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
  headlineKey: "proHome.notVisibleTitle" | "proHome.visibleTitle" | "proHome.visibleTitleOnline";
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

/** Legacy rows without service_mode apply to every mode the provider offers (deploy gap). */
export function rowModesForEligibilityRow(
  row: MarketplaceEligibilityRpcRow,
  offeringMode: string | null | undefined,
): Array<"online" | "in_person"> {
  if (row.service_mode === "online" || row.service_mode === "in_person") {
    return [row.service_mode];
  }
  return offeredServiceModes(offeringMode);
}

/** Rows for each mode the provider chose; drops checks for modes they do not offer. */
export function filterEligibilityRowsForOffering(
  rows: readonly MarketplaceEligibilityRpcRow[],
  offeringMode: string | null | undefined,
): MarketplaceEligibilityRpcRow[] {
  const allowed = new Set(offeredServiceModes(offeringMode));
  return rows.filter((row) =>
    rowModesForEligibilityRow(row, offeringMode).some((m) => allowed.has(m)),
  );
}

type ServiceModeState = {
  service_id: string;
  service_name_ar?: string | null;
  service_name_en?: string | null;
  online?: MarketplaceEligibilityRpcRow;
  in_person?: MarketplaceEligibilityRpcRow;
};

function rowIsOnlyUnsupportedDeliveryMode(row: MarketplaceEligibilityRpcRow): boolean {
  const reasons = row.failure_reasons ?? [];
  if (!reasons.length) return false;
  return reasons.every((reason) => {
    const mapped = mapMarketplaceEligibilityFailureReason(reason, row.service_id);
    return eligibilityReasonTailIsUnsupportedDeliveryMode(eligibilityReasonI18nTail(mapped));
  });
}

/** Drops unsupported-delivery reasons when another substantive reason remains on the row. */
function rowWithoutUnsupportedDeliveryFailures(
  row: MarketplaceEligibilityRpcRow,
): MarketplaceEligibilityRpcRow | null {
  const failure_reasons = (row.failure_reasons ?? []).filter((reason) => {
    const mapped = mapMarketplaceEligibilityFailureReason(reason, row.service_id);
    return !eligibilityReasonTailIsUnsupportedDeliveryMode(eligibilityReasonI18nTail(mapped));
  });
  if (!failure_reasons.length) return null;
  return { ...row, failure_reasons };
}

/** One line when online/category switches are the only blockers (prefer service over category). */
function squashOnlyUnsupportedDeliveryFailures(
  rows: MarketplaceEligibilityRpcRow[],
): MarketplaceEligibilityRpcRow | null {
  const unsupported = rows.filter(rowIsOnlyUnsupportedDeliveryMode);
  if (!unsupported.length) return null;
  const reasons = new Set<string>();
  for (const row of unsupported) {
    for (const reason of row.failure_reasons ?? []) reasons.add(reason);
  }
  const prefer =
    [...reasons].find((r) => r.includes("service is not enabled")) ?? [...reasons][0];
  const base = unsupported.find((r) => r.service_mode === "online") ?? unsupported[0];
  return { ...base, failure_reasons: prefer ? [prefer] : [] };
}

function byService(
  rows: readonly MarketplaceEligibilityRpcRow[],
  offeringMode: string | null | undefined,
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
    for (const mode of rowModesForEligibilityRow(row, offeringMode)) {
      if (mode === "online") cur.online = row;
      else cur.in_person = row;
    }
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
  for (const state of byService(filtered, offeringMode).values()) {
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
        if (row && !row.is_eligible) {
          const stripped = rowWithoutUnsupportedDeliveryFailures(row);
          if (stripped) out.push(stripped);
        }
      }
    } else {
      const failing = modes
        .map((m) => (m === "online" ? state.online : state.in_person))
        .filter((row): row is MarketplaceEligibilityRpcRow => !!row && !row.is_eligible);
      const substantive = failing
        .map((row) => rowWithoutUnsupportedDeliveryFailures(row))
        .filter((row): row is MarketplaceEligibilityRpcRow => !!row);
      if (substantive.length) {
        for (const row of substantive) out.push(row);
      } else {
        const squashed = squashOnlyUnsupportedDeliveryFailures(failing);
        if (squashed) out.push(squashed);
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
  const services = byService(filtered, offeringMode);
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
