import { describe, expect, it } from "vitest";
import {
  canContinueElderRecipient,
  familyMemberSelectableForElderCare,
  isElderCareCategorySlug,
} from "../elderCareRecipient";

describe("elder care recipient", () => {
  it("recognises the elderly-care category slug", () => {
    expect(isElderCareCategorySlug("elderly-care")).toBe(true);
    expect(isElderCareCategorySlug("babysitting")).toBe(false);
  });

  it("requires an adult family member with a birth date", () => {
    expect(familyMemberSelectableForElderCare({ id: "1" }).ok).toBe(false);
    expect(
      familyMemberSelectableForElderCare({ id: "1", date_of_birth: "2015-01-01" }).reason,
    ).toBe("too_young");
    expect(
      familyMemberSelectableForElderCare({ id: "1", date_of_birth: "1950-01-01" }).ok,
    ).toBe(true);
  });

  it("continues only when the chosen member is eligible", () => {
    const members = [
      { id: "child", date_of_birth: "2015-01-01" },
      { id: "parent", date_of_birth: "1950-01-01" },
    ];
    expect(canContinueElderRecipient("child", members)).toBe(false);
    expect(canContinueElderRecipient("parent", members)).toBe(true);
  });
});