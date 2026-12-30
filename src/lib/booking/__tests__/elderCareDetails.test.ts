import { describe, expect, it, vi } from "vitest";
import {
  buildElderCareDetails,
  consumeNeedsNursing,
  writeNeedsNursing,
  NEEDS_NURSING_HANDOFF_MS,
  companionBlockedByNursing,
  elderCareTypeLabelKey,
  filterProvidersByNursingNeed,
  elderCareAnswersReady,
  elderTasksForService,
  EMPTY_ELDER_CARE_ANSWERS,
  toggleElderTask,
  elderCareAddressAccessLines,
} from "../elderCareDetails";
import { buildBookingRequest } from "../bookingRequest";
import { bookingSubmissionFingerprint } from "../idempotency";

describe("elder care booking details", () => {
  it("maps tasks per service slug", () => {
    expect(elderTasksForService("elderly-companionship")).toContain("bp");
    expect(elderTasksForService("elderly-overnight-assistance")).toEqual(["overnight_care"]);
    expect(elderTasksForService("unknown")).toEqual([]);
  });

  it("requires tasks and home presence before continue, not caregiver gender", () => {
    expect(elderCareAnswersReady(EMPTY_ELDER_CARE_ANSWERS, "elderly-companionship", "nurse")).toBe(
      false,
    );
    const ready = {
      ...EMPTY_ELDER_CARE_ANSWERS,
      needsNursing: false,
      tasks: ["bp"],
      homePresence: "family_present" as const,
    };
    expect(elderCareAnswersReady(ready, "elderly-companionship", "nurse")).toBe(true);
    expect(
      elderCareAnswersReady({ ...ready, needsNursing: null }, "elderly-companionship", "nurse"),
    ).toBe(false);
  });

  it("sends needs_nursing in the details payload", () => {
    const base = {
      ...EMPTY_ELDER_CARE_ANSWERS,
      tasks: ["bp"],
      homePresence: "alone" as const,
      caregiverGender: "any" as const,
    };
    expect(
      buildElderCareDetails({ ...base, needsNursing: true }, "elderly-companionship", "nurse")
        .needs_nursing,
    ).toBe(true);
    expect(
      buildElderCareDetails({ ...base, needsNursing: false }, "elderly-companionship", "nurse")
        .needs_nursing,
    ).toBe(false);
  });

  it("shows nurses only when the case needs nursing", () => {
    const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const types = { a: "nurse", b: "companion" } as const;
    expect(filterProvidersByNursingNeed(list, types, true).map((p) => p.id)).toEqual(["a"]);
    expect(filterProvidersByNursingNeed(list, types, false)).toHaveLength(3);
    expect(filterProvidersByNursingNeed(list, types, null)).toHaveLength(3);
    expect(companionBlockedByNursing("companion", true)).toBe(true);
    expect(companionBlockedByNursing("nurse", true)).toBe(false);
    expect(companionBlockedByNursing("companion", false)).toBe(false);
  });

  it("labels the provider type by gender", () => {
    expect(elderCareTypeLabelKey("nurse", "female")).toBe(
      "elderCareBooking.providerType.nurseFemale",
    );
    expect(elderCareTypeLabelKey("companion", "Male")).toBe(
      "elderCareBooking.providerType.companionMale",
    );
    expect(elderCareTypeLabelKey("companion", null)).toBe(
      "elderCareBooking.providerType.companion",
    );
  });

  it("omits address_access when optional fields are untouched", () => {
    const answers = {
      ...EMPTY_ELDER_CARE_ANSWERS,
      needsNursing: false,
      tasks: ["bp"],
      homePresence: "alone" as const,
    };
    const details = buildElderCareDetails(answers, "elderly-companionship", "nurse");
    expect(details).not.toHaveProperty("address_access");
    expect(details.caregiver_gender_preference).toBe("any");
  });

  it("builds RPC payload and includes it in booking fingerprint", () => {
    const answers = {
      needsNursing: false,
      tasks: toggleElderTask([], "sugar"),
      homePresence: "alone" as const,
      caregiverGender: "any" as const,
      addressAccess: { landmark: "Gate 2", floor: "3", hasElevator: true },
    };
    const details = buildElderCareDetails(answers, "elderly-companionship", "nurse");
    expect(details.tasks).toEqual(["sugar"]);
    expect(details.caregiver_gender_preference).toBe("any");
    expect(details.address_access?.landmark).toBe("Gate 2");

    const payload = buildBookingRequest({
      providerId: "p",
      serviceId: "s",
      addressId: "a",
      forWhom: "member",
      start: new Date("2026-12-10T08:00:00Z"),
      end: new Date("2026-12-10T10:00:00Z"),
      promoStatus: "",
      appliedPromoId: null,
      notes: "",
      eitherRequirements: [],
      requirementChoices: {},
      selectedCapability: null,
      supervisionMode: null,
      elderCareDetails: details,
    });
    expect(payload.elder_care_details).toEqual(details);
    expect(bookingSubmissionFingerprint(payload)).toContain("sugar");
  });
});

describe("elderCareAddressAccessLines", () => {
  it("returns landmark, floor, and explicit elevator no", () => {
    const lines = elderCareAddressAccessLines({
      landmark: "Cairo Tower",
      floor: "3",
      has_elevator: false,
    });
    expect(lines.map((l) => l.labelKey)).toEqual([
      "elderCareBooking.landmark",
      "elderCareBooking.floor",
      "elderCareBooking.elevatorLabel",
    ]);
    expect(lines[2].valueKey).toBe("elderCareBooking.elevatorNo");
  });

  it("hands the nursing answer to one booking only, and drops it when old", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    writeNeedsNursing(false, 1000);
    expect(consumeNeedsNursing(2000)).toBe(false);
    expect(consumeNeedsNursing(2000)).toBeNull();
    writeNeedsNursing(true, 1000);
    expect(consumeNeedsNursing(1000 + NEEDS_NURSING_HANDOFF_MS + 1)).toBeNull();
    vi.unstubAllGlobals();
  });
});
