import { describe, expect, it } from "vitest";
import { buildApplyReadiness } from "@shared/provider/applyReadiness";

const draft = {
  name: "",
  mode: "in_person" as const,
  governorate: "",
  zones: [],
  services: [],
  prices: {},
  front: false,
  back: false,
  agreed: false,
  nursingSyndicate: false,
  nursingQualification: false,
};

describe("apply readiness (shared with web)", () => {
  it("lists ID front/back and agreement, never other service documents", () => {
    const ids = buildApplyReadiness(draft, []).map((i) => i.id);
    expect(ids).toEqual([
      "name",
      "area",
      "governorate",
      "services",
      "idFront",
      "idBack",
      "agreement",
    ]);
  });
  it("marks completed items", () => {
    const items = buildApplyReadiness({ ...draft, name: "x", front: true }, []);
    expect(items.find((i) => i.id === "name")?.ok).toBe(true);
    expect(items.find((i) => i.id === "idBack")?.ok).toBe(false);
  });
  it("adds birth date, photo and care type only for flows that collect them", () => {
    const mobile = buildApplyReadiness(
      { ...draft, birthDate: "", hasPhoto: false, careType: null },
      [],
    ).map((i) => i.id);
    expect(mobile).toEqual(expect.arrayContaining(["birthDate", "photo"]));
    expect(mobile).not.toContain("careType");
  });
});

describe("apply work type (mobile step 2)", () => {
  it("keeps the readiness items the same; the type is derived from the services", async () => {
    const { inferApplyWorkType, servicesForWorkType } =
      await import("@shared/provider/applyWorkType");
    const catalog = [
      { id: "s1", category: { slug: "babysitting" } },
      { id: "s2", category: { slug: "quran" } },
    ];
    expect(inferApplyWorkType(catalog, ["s2"])).toBe("teacher");
    expect(servicesForWorkType(catalog, "babysitting").map((s) => s.id)).toEqual(["s1"]);
    expect(buildApplyReadiness(draft, []).find((i) => i.id === "services")?.ok).toBe(false);
  });
});

describe("servicesToRemove", () => {
  it("removes the old type services when the type changes", async () => {
    const { servicesToRemove } = await import("@/lib/provider/applyDraft");
    const catalog = [{ id: "baby" }, { id: "quran" }];
    const saved = [{ service_id: "baby", status: "pending" }];
    expect(servicesToRemove(saved, catalog, ["quran"])).toEqual(["baby"]);
    expect(servicesToRemove(saved, catalog, ["baby"])).toEqual([]);
    expect(servicesToRemove([{ service_id: "baby", status: "approved" }], catalog, [])).toEqual([]);
  });
});

import {
  readMissingCodes,
  serverMissingItems,
  serverMissingLabelKey,
} from "@shared/provider/applyServerMissing";
import { describe as describeServer, expect as expectServer, it as itServer } from "vitest";

// The app wizard shows the server's missing list after a refused submit and opens the step
// and section that ask for each item (no client copy of the rules).
describeServer("server missing items in the app wizard", () => {
  itServer("reads completionErrors from the refused submit and orders them by step", () => {
    const error = Object.assign(new Error("submission_incomplete"), {
      completionErrors: {
        review: "accuracy_confirmation_required",
        gender: "gender_required",
        experience: "babysitting_details_required",
      },
    });
    const items = serverMissingItems(readMissingCodes(error));
    expectServer(items.map((i) => [i.code, i.step, i.anchor])).toEqual([
      ["gender_required", 2, "services"],
      ["babysitting_details_required", 2, "services"],
      ["accuracy_confirmation_required", 3, "agreement"],
    ]);
    expectServer(serverMissingLabelKey("gender_required")).toBe(
      "pro.onboardingWizard.errors.gender_required",
    );
  });
  itServer("prefers the full missing list: two items of one section both show", () => {
    const error = Object.assign(new Error("submission_incomplete"), {
      completionErrors: { personal: "profile_photo_required" },
      completionMissing: ["personal_details_incomplete", "profile_photo_required"],
    });
    expectServer(serverMissingItems(readMissingCodes(error)).map((i) => i.code)).toEqual([
      "personal_details_incomplete",
      "profile_photo_required",
    ]);
  });
  itServer("an error without completionErrors gives no items", () => {
    expectServer(serverMissingItems(readMissingCodes(new Error("x")))).toEqual([]);
  });
});

import {
  parseSavedApplyDraft as parseStoredDraft,
  serializeApplyDraft as serializeStoredDraft,
} from "@/lib/provider/applyDraftStorage";

// Interrupted session (app closed before a server save): the new wizard fields come back.
describeServer("stored apply draft keeps babysitting details and gender", () => {
  itServer("round-trips maxChildren, ageGroups and gender; ignores bad values", () => {
    const raw = serializeStoredDraft(2, {
      name: "A",
      mode: "in_person",
      governorate: "cairo",
      zones: [],
      services: [],
      prices: {},
      front: false,
      back: false,
      agreed: false,
      nursingSyndicate: false,
      nursingQualification: false,
      careType: null,
      birthDate: "",
      hasPhoto: false,
      maxChildren: 3,
      ageGroups: ["toddler"],
      gender: "female",
    });
    const parsed = parseStoredDraft(raw);
    expectServer(parsed?.draft).toMatchObject({
      maxChildren: 3,
      ageGroups: ["toddler"],
      gender: "female",
    });
    const bad = parseStoredDraft(
      JSON.stringify({ step: 2, draft: { maxChildren: "x", ageGroups: [1], gender: "robot" } }),
    );
    expectServer(bad?.draft.maxChildren).toBeUndefined();
    expectServer(bad?.draft.ageGroups).toEqual([]);
    expectServer(bad?.draft.gender).toBeUndefined();
  });
});
