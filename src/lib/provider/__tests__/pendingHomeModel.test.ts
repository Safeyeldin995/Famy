import { describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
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
  it("keeps completed tasks in order and includes category tasks only when applicable", () => {
    expect(pendingHomeModel(data).items.map((item) => item.key)).toEqual([
      "photo",
      "about",
      "babysitting",
      "subjects",
      "reference",
      "personal",
      "hours",
    ]);
    for (const needsBabysitting of [false, true]) {
      for (const needsSubjects of [false, true]) {
        const model = pendingHomeModel({ ...data, needsBabysitting, needsSubjects });
        expect(model.items.some((item) => item.key === "babysitting")).toBe(needsBabysitting);
        expect(model.items.some((item) => item.key === "subjects")).toBe(needsSubjects);
        expect(model.items.filter((item) => item.done).map((item) => item.key)).toEqual([
          "photo",
          "reference",
          "hours",
        ]);
        // About and reference are optional, so only required steps count.
        expect(model.total).toBe(5 + Number(needsBabysitting) + Number(needsSubjects));
      }
    }
  });

  it("marks only the first unfinished applicable task as next", () => {
    expect(
      pendingHomeModel(data)
        .items.filter((item) => item.next)
        .map((item) => item.key),
    ).toEqual(["babysitting"]);
    expect(
      pendingHomeModel({ ...data, about: true, needsBabysitting: false })
        .items.filter((item) => item.next)
        .map((item) => item.key),
    ).toEqual(["subjects"]);
  });

  it("counts the submitted application as done and Famy review as pending", () => {
    const model = pendingHomeModel(data);
    expect(model.done).toBe(3);
    expect(model.total).toBe(7);
    expect(model.remaining).toBe(3);
    expect(model.strokeDashoffset).toBeCloseTo(150.8 * (1 - 3 / 7));
  });

  it("lists about and reference as optional steps that never block", () => {
    const model = pendingHomeModel({ ...data, about: false, reference: false });
    expect(model.items.filter((item) => item.optional).map((item) => item.key)).toEqual([
      "about",
      "reference",
    ]);
    expect(model.remaining).toBe(3);
    const allRequiredDone = pendingHomeModel({
      ...data,
      about: false,
      reference: false,
      babysitting: true,
      subjects: true,
      personal: true,
    });
    expect(allRequiredDone.remaining).toBe(0);
    expect(allRequiredDone.items.some((item) => item.next)).toBe(false);
  });

  it.each([
    [0, "أكملت كل خطواتك", "All steps done"],
    [1, "تبقت خطوة واحدة", "1 step left"],
    [2, "تبقت خطوتان", "2 steps left"],
    [3, "تبقت 3 خطوات", "3 steps left"],
  ])("renders the title for %i remaining tasks", (remaining, ar, en) => {
    const model = pendingHomeModel({
      ...data,
      needsBabysitting: false,
      needsSubjects: false,
      photo: remaining < 1,
      about: false,
      reference: false,
      personal: remaining < 2,
      hours: remaining < 3,
    });
    expect(model.remaining).toBe(remaining);
    expect(i18n.getFixedT("ar")(model.titleKey, { remaining })).toBe(ar);
    expect(i18n.getFixedT("en")(model.titleKey, { remaining })).toBe(en);
    expect(model.subtitleKey).toBe(
      `providerApply.pending.${remaining ? "stepsHint" : "reviewingHint"}`,
    );
    if (remaining === 0) {
      expect(model.items.some((item) => item.next)).toBe(false);
      expect(model.done).toBe(4);
      expect(model.total).toBe(5);
      expect(model.strokeDashoffset).toBeGreaterThan(0);
    }
  });
});
