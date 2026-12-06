import { describe, expect, it, vi } from "vitest";
import {
  careTypeFromSnapshot,
  elderCareTermsInputValid,
  saveProviderElderCareTerms,
} from "../elderCareTerms";

describe("elderCareTerms", () => {
  it("validates care type before save", () => {
    expect(elderCareTermsInputValid("nurse")).toBe(true);
    expect(elderCareTermsInputValid("")).toBe(false);
    expect(careTypeFromSnapshot("nurse")).toBe("nurse");
    expect(careTypeFromSnapshot(undefined)).toBe("");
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
