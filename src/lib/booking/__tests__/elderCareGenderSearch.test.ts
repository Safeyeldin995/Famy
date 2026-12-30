import { describe, expect, it } from "vitest";
import {
  buildElderCareDetails,
  elderAutoTask,
  elderCareAnswersReady,
  elderCareGenderEmptyOffer,
  elderTasksForService,
  EMPTY_ELDER_CARE_ANSWERS,
  settleElderCareAnswers,
  shouldShowElderCareTaskPicker,
} from "../elderCareDetails";

describe("elder care gender search and booking", () => {
  it("does not require caregiver gender at booking; payload defaults to any", () => {
    const ready = {
      ...EMPTY_ELDER_CARE_ANSWERS,
      needsNursing: false,
      tasks: ["bp"],
      homePresence: "family_present" as const,
    };
    expect(elderCareAnswersReady(ready, "elderly-companionship", "nurse")).toBe(true);
    expect(
      buildElderCareDetails(ready, "elderly-companionship", "nurse").caregiver_gender_preference,
    ).toBe("any");
  });

  it("still opens a legacy draft but always stores any on the booking", () => {
    const draft = {
      ...EMPTY_ELDER_CARE_ANSWERS,
      needsNursing: false,
      tasks: ["bp"],
      homePresence: "alone" as const,
      caregiverGender: "female" as const,
    };
    expect(elderCareAnswersReady(draft, "elderly-companionship", "nurse")).toBe(true);
    expect(
      buildElderCareDetails(draft, "elderly-companionship", "nurse").caregiver_gender_preference,
    ).toBe("any");
  });

  it("replaces stale tasks when switching to a single-task service", () => {
    for (const slug of ["elderly-doctor-escort", "elderly-overnight-assistance"] as const) {
      for (const type of ["nurse", "companion"] as const) {
        const fromVisit = settleElderCareAnswers(
          { ...EMPTY_ELDER_CARE_ANSWERS, needsNursing: false, tasks: ["bp"] },
          "elderly-companionship",
          type,
        );
        const settled = settleElderCareAnswers(fromVisit, slug, type);
        expect(settled.tasks).toEqual([elderAutoTask(slug)]);
        expect(buildElderCareDetails(settled, slug, type).tasks).toEqual([elderAutoTask(slug)]);
      }
    }
  });

  it("offers gender reset when nursing filters out gender-matched providers", () => {
    expect(
      elderCareGenderEmptyOffer({
        genderPreference: "female",
        searchCount: 2,
        listCount: 2,
        sortedCount: 0,
        searchSettled: true,
        needsNursing: true,
      }),
    ).toBe(true);
  });

  it("auto-picks the only task for doctor escort and overnight care", () => {
    for (const slug of ["elderly-doctor-escort", "elderly-overnight-assistance"] as const) {
      expect(elderAutoTask(slug)).toBe(elderTasksForService(slug)[0]);
      expect(shouldShowElderCareTaskPicker(slug, "nurse")).toBe(false);
      const settled = settleElderCareAnswers(
        { ...EMPTY_ELDER_CARE_ANSWERS, needsNursing: false },
        slug,
        "nurse",
      );
      expect(settled.tasks).toEqual([elderAutoTask(slug)]);
      const ready = {
        ...EMPTY_ELDER_CARE_ANSWERS,
        needsNursing: false,
        homePresence: "family_present" as const,
        tasks: [],
      };
      expect(elderCareAnswersReady(ready, slug, "nurse")).toBe(true);
    }
  });

  it("still shows the task picker for daily assistance with many tasks", () => {
    expect(shouldShowElderCareTaskPicker("elderly-daily-assistance", "companion")).toBe(true);
    expect(
      elderCareAnswersReady(
        {
          ...EMPTY_ELDER_CARE_ANSWERS,
          needsNursing: false,
          homePresence: "alone" as const,
          tasks: [],
        },
        "elderly-daily-assistance",
        "companion",
      ),
    ).toBe(false);
  });
});
