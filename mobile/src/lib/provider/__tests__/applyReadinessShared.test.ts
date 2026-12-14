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
    expect(ids).toEqual(["name", "area", "services", "idFront", "idBack", "agreement"]);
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
