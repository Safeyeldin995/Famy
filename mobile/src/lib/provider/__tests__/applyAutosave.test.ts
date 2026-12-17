import { describe, expect, it } from "vitest";
import { mergeSavedApplyDraft, parseSavedApplyDraft, serializeApplyDraft } from "../applyAutosave";
import {
  applyStepReady,
  elderCareChoices,
  type ApplyDraft,
  type ApplyService,
} from "../applyDraft";

const server: ApplyDraft = {
  name: "",
  mode: "in_person",
  governorate: "",
  zones: [],
  services: [],
  prices: {},
  front: true,
  back: false,
  agreed: false,
  nursingSyndicate: false,
  nursingQualification: false,
  careType: null,
  birthDate: "",
  hasPhoto: false,
  maxChildren: null,
  ageGroups: [],
  gender: "",
};

const elder: ApplyService = {
  id: "elder",
  name_en: "Elder care",
  name_ar: "رعاية كبار السن",
  category: { slug: "elderly-care" },
  provider_pricing_allowed: false,
};

describe("apply autosave", () => {
  it("restores the step and the typed values, but takes uploads from the server", () => {
    const typed = {
      ...server,
      name: "أمل",
      careType: "nurse" as const,
      front: false,
      services: ["elder", "gone"],
    };
    const saved = parseSavedApplyDraft(serializeApplyDraft(2, typed));
    expect(saved?.step).toBe(2);
    const merged = mergeSavedApplyDraft(server, saved, { services: ["elder"], zones: [] });
    expect(merged.name).toBe("أمل");
    expect(merged.careType).toBe("nurse");
    expect(merged.services).toEqual(["elder"]);
    expect(merged.front).toBe(true);
  });
  it("ignores a broken saved value", () => {
    expect(parseSavedApplyDraft("{oops")).toBeNull();
    expect(parseSavedApplyDraft(null)).toBeNull();
  });
});

describe("elder care in apply", () => {
  it("hides the companion option until the price range is set", () => {
    expect(elderCareChoices(null)).toEqual(["nurse"]);
    expect(elderCareChoices({ min: 1, max: 2 })).toEqual(["companion", "nurse"]);
  });
  it("asks for the care type, and for nursing documents only from nurses", () => {
    const base = {
      ...server,
      services: ["elder"],
      name: "x",
      birthDate: "1990-01-01",
      hasPhoto: true,
      back: true,
      agreed: true,
    };
    expect(applyStepReady(2, base, [elder])).toBe(false);
    const companion = { ...base, careType: "companion" as const };
    expect(applyStepReady(2, companion, [elder])).toBe(true);
    expect(applyStepReady(3, companion, [elder])).toBe(true);
    expect(applyStepReady(3, { ...base, careType: "nurse" as const }, [elder])).toBe(false);
  });
});

it("keeps the babysitting details and gender through an interrupted session", () => {
  const raw = serializeApplyDraft(2, {
    ...server,
    maxChildren: 3,
    ageGroups: ["toddler", "school"],
    gender: "female",
  });
  const parsed = parseSavedApplyDraft(raw);
  expect(parsed?.draft.maxChildren).toBe(3);
  expect(parsed?.draft.ageGroups).toEqual(["toddler", "school"]);
  expect(parsed?.draft.gender).toBe("female");
  // Bad stored values are ignored instead of breaking the form.
  const bad = parseSavedApplyDraft(
    JSON.stringify({ step: 2, draft: { maxChildren: "x", ageGroups: [1], gender: "robot" } }),
  );
  expect(bad?.draft.maxChildren).toBeUndefined();
  expect(bad?.draft.ageGroups).toEqual([]);
  expect(bad?.draft.gender).toBeUndefined();
});
