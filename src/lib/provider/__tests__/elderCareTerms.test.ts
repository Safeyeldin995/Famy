import { describe, expect, it, vi } from "vitest";
import {
  careTypeFromSnapshot,
  elderCareAllowCompanionsFromSetting,
  elderCareTermsInputValid,
  saveProviderElderCareTerms,
  selectableElderCareCareTypes,
} from "../elderCareTerms";

describe("elderCareTerms", () => {
  it("validates care type before save", () => {
    expect(elderCareTermsInputValid("nurse")).toBe(true);
    expect(elderCareTermsInputValid("")).toBe(false);
    expect(careTypeFromSnapshot("nurse")).toBe("nurse");
    expect(careTypeFromSnapshot(undefined)).toBe("");
  });

  it("hides companion care type when elder_care_allow_companions is off", () => {
    expect(elderCareAllowCompanionsFromSetting(false)).toBe(false);
    expect(elderCareAllowCompanionsFromSetting("false")).toBe(false);
    expect(elderCareAllowCompanionsFromSetting(null)).toBe(false);
    expect(selectableElderCareCareTypes(false)).toEqual(["nurse"]);
    expect(elderCareTermsInputValid("companion", { allowCompanions: false })).toBe(false);
    expect(elderCareTermsInputValid("nurse", { allowCompanions: false })).toBe(true);
  });

  it("offers nurse and companion when elder_care_allow_companions is on", () => {
    expect(elderCareAllowCompanionsFromSetting(true)).toBe(true);
    expect(elderCareAllowCompanionsFromSetting("true")).toBe(true);
    expect(selectableElderCareCareTypes(true)).toEqual(["nurse", "companion"]);
    expect(elderCareTermsInputValid("companion", { allowCompanions: true })).toBe(true);
  });

  it("calls provider_set_elder_care_terms", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await saveProviderElderCareTerms({ rpc }, { care_type: "nurse", skills: ["diabetes"] });
    expect(rpc).toHaveBeenCalledWith("provider_set_elder_care_terms", {
      p_care_type: "nurse",
      p_skills: ["diabetes"],
    });
  });
});
