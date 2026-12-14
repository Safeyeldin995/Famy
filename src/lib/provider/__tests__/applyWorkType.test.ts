import { describe, expect, it } from "vitest";
import {
  applyWorkTypeOf,
  inferApplyWorkType,
  modeForWorkType,
  servicesForWorkType,
  workTypeFixesMode,
} from "../applyWorkType";

const services = [
  { id: "a", category: { slug: "babysitting" } },
  { id: "b", category: { slug: "elderly-care" } },
  { id: "c", category: { slug: "quran" } },
  { id: "d", category: { slug: "tutoring" } },
  { id: "e", category: null },
];

describe("apply work type", () => {
  it("maps categories to a type; teaching covers everything else", () => {
    expect(services.map(applyWorkTypeOf)).toEqual([
      "babysitting",
      "elder_care",
      "teacher",
      "teacher",
      "teacher",
    ]);
  });
  it("shows only the services of the chosen type", () => {
    expect(servicesForWorkType(services, "teacher").map((s) => s.id)).toEqual(["c", "d", "e"]);
    expect(servicesForWorkType(services, "elder_care").map((s) => s.id)).toEqual(["b"]);
    expect(servicesForWorkType(services, null)).toEqual([]);
  });
  it("infers the type of a saved draft", () => {
    expect(inferApplyWorkType(services, ["b"])).toBe("elder_care");
    expect(inferApplyWorkType(services, [])).toBeNull();
  });
  it("fixes the mode to in person for babysitting and elder care only", () => {
    expect(workTypeFixesMode("babysitting")).toBe(true);
    expect(workTypeFixesMode("elder_care")).toBe(true);
    expect(workTypeFixesMode("teacher")).toBe(false);
    expect(modeForWorkType("babysitting", "online")).toBe("in_person");
    expect(modeForWorkType("teacher", "both")).toBe("both");
  });
});
