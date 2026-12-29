export type ElderCareDiscoveryTerms = {
  care_type: "nurse" | "companion";
  licensed: boolean;
};

/** Same rule as the elder-care door: licensed nurses only; companions unless nursing is needed. */
export function elderCareProviderPassesDiscoverySafety(
  terms: ElderCareDiscoveryTerms | null | undefined,
  needsNursing: boolean | null,
  options: { verified: boolean },
): boolean {
  if (!options.verified || !terms) return false;
  if (terms.care_type === "nurse") return terms.licensed;
  return terms.care_type === "companion" && needsNursing !== true;
}
