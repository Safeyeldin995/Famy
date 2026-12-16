import { describe, expect, it } from "vitest";
import { buildApplyReadiness } from "@shared/provider/applyReadiness";

const draft = {
  name: "",
  mode: "in_person" as const,
  governorate: "",
  zones: [],
  services: [],
  prices: {},
  front: false,
  back: false,
  agreed: false,
  nursingSyndicate: false,
  nursingQualification: false,
};

describe("apply readiness (shared with web)", () => {
  it("lists ID front/back and agreement, never other service documents", () => {
    const ids = buildApplyReadiness(draft, []).map((i) => i.id);
    expect(ids).toEqual(["name", "area", "governorate", "services", "idFront", "idBack", "agreement"]);
  });
  it("marks completed items", () => {
    const items = buildApplyReadiness({ ...draft, name: "x", front: true }, []);
    expect(items.find((i) => i.id === "name")?.ok).toBe(true);
    expect(items.find((i) => i.id === "idBack")?.ok).toBe(false);
  });
  it("adds birth date, photo and care type only for flows that collect them", () => {
    const mobile = buildApplyReadiness(
      { ...draft, birthDate: "", hasPhoto: false, careType: null },
      [],
    ).map((i) => i.id);
    expect(mobile).toEqual(expect.arrayContaining(["birthDate", "photo"]));
    expect(mobile).not.toContain("careType");
  });
});

describe("apply work type (mobile step 2)", () => {
  it("keeps the readiness items the same; the type is derived from the services", async () => {
    const { inferApplyWorkType, servicesForWorkType } =
      await import("@shared/provider/applyWorkType");
    const catalog = [
      { id: "s1", category: { slug: "babysitting" } },
      { id: "s2", category: { slug: "quran" } },
    ];
    expect(inferApplyWorkType(catalog, ["s2"])).toBe("teacher");
    expect(servicesForWorkType(catalog, "babysitting").map((s) => s.id)).toEqual(["s1"]);
    expect(buildApplyReadiness(draft, []).find((i) => i.id === "services")?.ok).toBe(false);
  });
});

describe("servicesToRemove", () => {
  it("removes the old type services when the type changes", async () => {
    const { servicesToRemove } = await import("@/lib/provider/applyDraft");
    const catalog = [{ id: "baby" }, { id: "quran" }];
    const saved = [{ service_id: "baby", status: "pending" }];
    expect(servicesToRemove(saved, catalog, ["quran"])).toEqual(["baby"]);
    expect(servicesToRemove(saved, catalog, ["baby"])).toEqual([]);
    expect(servicesToRemove([{ service_id: "baby", status: "approved" }], catalog, [])).toEqual([]);
  });
});

import { describe as describeApply, expect as expectApply, it as itApply } from "vitest";
import {
  applyStepReady as stepReadyApply,
  applyReadinessFor as readinessForApply,
  type ApplyDraft as ApplyDraftApply,
} from "@/lib/provider/applyDraft";

// The app wizard uses the shared readiness (@shared/provider/applyDraft), so the same
// server rules apply in the app: babysitting needs max children and an age group,
// elder care needs a gender (provider_onboarding_requirements, 20261217090000).
const sitterElderServices = [
  { id: "sit", slug: "hourly-babysitting", provider_pricing_allowed: false, category: { slug: "babysitting" } },
  { id: "elder", slug: "elderly-companionship", provider_pricing_allowed: true, minimum_price: 220, maximum_price: 800, category: { slug: "elderly-care" } },
] as never[];

const sitterBase: ApplyDraftApply = {
  name: "Applicant",
  mode: "in_person",
  governorate: "cairo",
  zones: ["z"],
  services: [],
  prices: {},
  front: true,
  back: true,
  agreed: true,
  nursingSyndicate: false,
  nursingQualification: false,
  careType: null,
  birthDate: "1990-01-01",
  hasPhoto: true,
  maxChildren: null,
  ageGroups: [],
  gender: "",
};

const missingApply = (draft: ApplyDraftApply) =>
  readinessForApply(draft, sitterElderServices, null).filter((i) => !i.ok).map((i) => i.id);

describeApply("app apply wizard: babysitting details and elder-care gender", () => {
  itApply("babysitting blocks step 2 until max children and an age group are chosen", () => {
    const draft = { ...sitterBase, services: ["sit"] };
    expectApply(missingApply(draft)).toContain("babysittingDetails");
    expectApply(stepReadyApply(2, draft, sitterElderServices, null)).toBe(false);
    const done = { ...draft, maxChildren: 2, ageGroups: ["toddler"] };
    expectApply(missingApply(done)).not.toContain("babysittingDetails");
    expectApply(stepReadyApply(2, done, sitterElderServices, null)).toBe(true);
  });

  itApply("elder care asks the gender", () => {
    const draft = { ...sitterBase, services: ["elder"], careType: "nurse" as const, prices: { elder: 300 } };
    expectApply(missingApply(draft)).toContain("gender");
    expectApply(missingApply({ ...draft, gender: "female" })).not.toContain("gender");
  });

  itApply("neither item shows for other services", () => {
    expectApply(missingApply({ ...sitterBase, services: [] })).not.toContain("gender");
    expectApply(missingApply({ ...sitterBase, services: [] })).not.toContain("babysittingDetails");
  });
});
