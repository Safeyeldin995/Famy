import { describe, expect, it } from "vitest";
import {
  discoverySearchCategoryMatches,
  mergeDiscoverySearchProviders,
} from "../discoverySearchMerge";

const elderNurse = {
  id: "n1",
  is_verified: true,
  services: [{ service: { category: { slug: "elderly-care" } } }],
};
const elderBad = {
  id: "n2",
  is_verified: true,
  services: [{ service: { category: { slug: "elderly-care" } } }],
};
const sitter = {
  id: "b1",
  is_verified: true,
  services: [{ service: { category: { slug: "babysitting" } } }],
};
const dual = {
  id: "d1",
  is_verified: true,
  services: [
    { service: { category: { slug: "elderly-care" } } },
    { service: { category: { slug: "babysitting" } } },
  ],
};

const terms = [
  { provider_id: "n1", care_type: "nurse" as const, licensed: true },
  { provider_id: "n2", care_type: "nurse" as const, licensed: false },
  { provider_id: "d1", care_type: "nurse" as const, licensed: false },
];

describe("mergeDiscoverySearchProviders", () => {
  it("filters unsafe elder rows before merge but keeps them for babysitting", () => {
    const all = mergeDiscoverySearchProviders({
      filter: "all",
      babysitting: [sitter, dual],
      teaching: [],
      elderCare: [elderNurse, elderBad],
      elderTerms: terms,
      unique: (rows) => rows,
    });
    expect(all.map((p) => p.id).sort()).toEqual(["b1", "d1", "n1"]);

    const elderChip = mergeDiscoverySearchProviders({
      filter: "elderly-care",
      babysitting: [],
      teaching: [],
      elderCare: [elderNurse, elderBad],
      elderTerms: terms,
      unique: (rows) => rows,
    });
    expect(elderChip.map((p) => p.id)).toEqual(["n1"]);

    const babysit = mergeDiscoverySearchProviders({
      filter: "babysitting",
      babysitting: [sitter, dual],
      teaching: [],
      elderCare: [elderNurse],
      elderTerms: terms,
      unique: (rows) => rows,
    });
    expect(babysit.map((p) => p.id).sort()).toEqual(["b1", "d1"]);
  });

  it("matches elder care in category chip sources", () => {
    const sources = [elderNurse, sitter];
    expect(discoverySearchCategoryMatches("elderly-care", elderNurse, sources)).toBe(true);
    expect(discoverySearchCategoryMatches("elderly-care", sitter, sources)).toBe(false);
  });
});