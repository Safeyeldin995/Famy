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

