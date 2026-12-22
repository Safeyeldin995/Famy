import { describe, expect, it } from "vitest";
import { selectedIncludesElderCare } from "../applyElderCare";

describe("applyElderCare", () => {
  const elder = { id: "e1", category: { slug: "elderly-care" } };
  const babysitting = { id: "b1", category: { slug: "babysitting" } };

  it("detects elder-care selection", () => {
    expect(selectedIncludesElderCare([elder, babysitting], ["e1"])).toBe(true);
    expect(selectedIncludesElderCare([elder, babysitting], ["b1"])).toBe(false);
  });
});
