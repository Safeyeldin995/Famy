import { describe, expect, it } from "vitest";
import { pendingHomeModel, type PendingHomeData } from "../pendingHomeModel";

const data: PendingHomeData = {
  hours: true,
  photo: true,
  about: false,
  personal: false,
  reference: true,
  babysitting: false,
  needsBabysitting: true,
  elderCare: false,
  needsElderCare: false,
  subjects: false,
  needsSubjects: true,
};

describe("pending home model", () => {
  it("lists tasks in order, category tasks only when applicable, with no personal row", () => {
    expect(pendingHomeModel(data).items.map((item) => item.key)).toEqual([
      "photo", "about", "babysitting", "subjects", "reference", "hours",
    ]);
    expect(pendingHomeModel({ ...data, needsElderCare: true }).items.map((i) => i.key)).toContain("elder-care");
  });

  it("only photo and the elder care type are required (the server's list)", () => {
    const m = pendingHomeModel({ ...data, needsElderCare: true, photo: false });
    expect(m.items.filter((i) => !i.optional).map((i) => i.key)).toEqual(["photo", "babysitting", "elder-care"]);
    expect(m.remaining).toBe(3);
    expect(m.items.filter((i) => i.next).map((i) => i.key)).toEqual(["photo"]);
  });

  it("has nothing remaining once the required items are done", () => {
    const m = pendingHomeModel({ ...data, babysitting: true, about: false, reference: false, hours: false });
    expect(m.remaining).toBe(0);
    expect(m.items.some((i) => i.next)).toBe(false);
  });
});
