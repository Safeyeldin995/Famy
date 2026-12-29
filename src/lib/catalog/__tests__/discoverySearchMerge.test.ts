import { describe, expect, it } from "vitest";
import {
  discoverySearchCategoryMatches,
  mergeDiscoverySearchProviders,
} from "../discoverySearchMerge";

/** Same merge as `mobile/src/lib/presentation.ts` `uniqueProviders`. */
function uniqueProviders<T extends { id: string; services: { service: { id: string } }[] }>(
  rows: T[],
): T[] {
  const seen = new Map<string, T>();
  for (const row of rows) {
    const previous = seen.get(row.id);
    if (!previous) seen.set(row.id, { ...row, services: [...row.services] });
    else {
      const ids = new Set(previous.services.map((entry) => entry.service.id));
      previous.services.push(
        ...row.services.filter((entry) => !ids.has(entry.service.id)),
      );
    }
  }
  return [...seen.values()];
}

const mk = (id: string, slug: string, serviceId = `${id}-svc`) => ({
  id,
  is_verified: true,
  services: [{ service: { id: serviceId, category: { slug } } }],
});

const elderNurse = mk("n1", "elderly-care");
const elderUnlicensed = mk("n2", "elderly-care");
const sitter = mk("b1", "babysitting");
const dualBabysitting = mk("dual", "babysitting", "dual-bab");
const dualElder = mk("dual", "elderly-care", "dual-elder");
const elderUnknownType = mk("u1", "elderly-care");

const terms = [
  { provider_id: "n1", care_type: "nurse" as const, licensed: true },
  { provider_id: "n2", care_type: "nurse" as const, licensed: false },
  { provider_id: "dual", care_type: "nurse" as const, licensed: true },
  { provider_id: "u1", care_type: null, licensed: null },
];

const unique = uniqueProviders;

describe("mergeDiscoverySearchProviders", () => {
  it("filters unsafe elder rows, dedupes with uniqueProviders, and keeps babysitting-only rows", () => {
    const all = mergeDiscoverySearchProviders({
      filter: "all",
      babysitting: [sitter, dualBabysitting],
      teaching: [],
      elderCare: [elderNurse, elderUnlicensed, dualElder],
      elderTerms: terms,
      unique,
    });
    expect(all.map((p) => p.id).sort()).toEqual(["b1", "dual", "n1"]);
    const dual = all.find((p) => p.id === "dual");
    expect(dual?.services.map((s) => s.service.category?.slug).sort()).toEqual([
      "babysitting",
      "elderly-care",
    ]);

    const elderChip = mergeDiscoverySearchProviders({
      filter: "elderly-care",
      babysitting: [],
      teaching: [],
      elderCare: [elderNurse, elderUnlicensed, dualElder],
      elderTerms: terms,
      unique,
    });
    expect(elderChip.map((p) => p.id).sort()).toEqual(["dual", "n1"]);

    const babysit = mergeDiscoverySearchProviders({
      filter: "babysitting",
      babysitting: [sitter, dualBabysitting],
      teaching: [],
      elderCare: [elderNurse],
      elderTerms: terms,
      unique,
    });
    expect(babysit.map((p) => p.id).sort()).toEqual(["b1", "dual"]);
  });

  it("hides elder rows when terms are missing or care type is unknown", () => {
    const elderWhenTermsLoading = mergeDiscoverySearchProviders({
      filter: "elderly-care",
      babysitting: [],
      teaching: [],
      elderCare: [elderNurse, elderUnknownType],
      elderTerms: undefined,
      unique,
    });
    expect(elderWhenTermsLoading).toEqual([]);

    const babysitWhileTermsLoading = mergeDiscoverySearchProviders({
      filter: "babysitting",
      babysitting: [sitter, dualBabysitting],
      teaching: [],
      elderCare: [dualElder, elderNurse],
      elderTerms: undefined,
      unique,
    });
    expect(babysitWhileTermsLoading.map((p) => p.id).sort()).toEqual(["b1", "dual"]);

    const unknownType = mergeDiscoverySearchProviders({
      filter: "elderly-care",
      babysitting: [],
      teaching: [],
      elderCare: [elderUnknownType, elderNurse],
      elderTerms: terms,
      unique,
    });
    expect(unknownType.map((p) => p.id)).toEqual(["n1"]);
  });

  it("matches elder care in category chip sources", () => {
    const sources = [elderNurse, sitter];
    expect(discoverySearchCategoryMatches("elderly-care", elderNurse, sources)).toBe(true);
    expect(discoverySearchCategoryMatches("elderly-care", sitter, sources)).toBe(false);
  });
});