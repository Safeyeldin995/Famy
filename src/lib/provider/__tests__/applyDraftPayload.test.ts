import { describe, expect, it } from "vitest";
import { applyBabysittingPayload, applyPersonalPayload } from "../applyDraft";

// The apply saves send what is on screen, so the server's readiness check judges the same
// draft: an emptied field is sent as empty, never left out (which would keep the old value).
describe("apply save payloads", () => {
  it("sends a cleared birth date as null", () => {
    expect(applyPersonalPayload({ name: "A", birthDate: "" })).toEqual({
      legal_name: "A",
      date_of_birth: null,
    });
    expect(applyPersonalPayload({ name: "", birthDate: "1990-05-01" })).toEqual({
      legal_name: "",
      date_of_birth: "1990-05-01",
    });
  });

  it("sends an emptied age group list, keeping saved notes for the chosen ones", () => {
    expect(applyBabysittingPayload({ maxChildren: 2, ageGroups: [] })).toEqual({
      max_children_per_booking: 2,
      age_group_capabilities: [],
    });
    expect(
      applyBabysittingPayload({ maxChildren: null, ageGroups: ["toddler"] }, [
        { code: "toddler", years_experience: 3, note: "n" },
      ]),
    ).toEqual({
      max_children_per_booking: 1,
      age_group_capabilities: [{ code: "toddler", years_experience: 3, note: "n" }],
    });
  });
});
