import { describe, expect, it } from "vitest";
import {
  applyIdentityStepReady,
  selectedIncludesElderCare,
} from "../applyElderCare";

describe("applyElderCare", () => {
  const elder = { id: "e1", category: { slug: "elderly-care" } };
  const babysitting = { id: "b1", category: { slug: "babysitting" } };

  it("detects elder-care selection", () => {
    expect(selectedIncludesElderCare([elder, babysitting], ["e1"])).toBe(true);
    expect(selectedIncludesElderCare([elder, babysitting], ["b1"])).toBe(false);
  });

  it("requires nursing uploads only for elder care", () => {
    const base = {
      front: true,
      back: true,
      agreed: true,
      nursingSyndicate: false,
      nursingQualification: false,
    };
    expect(applyIdentityStepReady(base, [babysitting], ["b1"])).toBe(true);
    expect(applyIdentityStepReady(base, [elder], ["e1"])).toBe(false);
    expect(
      applyIdentityStepReady(
        { ...base, nursingSyndicate: true, nursingQualification: true },
        [elder],
        ["e1"],
      ),
    ).toBe(true);
  });
});