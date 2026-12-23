import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { toUIProvider } from "@/lib/db/adapters";
import {
  buildElderCareDetails,
  elderCareAnswersReady,
  elderCareLicensedLabelKey,
  elderSkillsForCareType,
  elderTasksForProvider,
  EMPTY_ELDER_CARE_ANSWERS,
  nursingAnswerLocked,
  settleElderCareAnswers,
  type ElderCareAnswers,
} from "../elderCareDetails";
import { eligibleElderRecipients } from "../elderCareRecipient";

const VISIT = "elderly-companionship";
const DAILY = "elderly-daily-assistance";
const NURSE_ONLY = ["injections", "wound_dressing"];
const answers = (patch: Partial<ElderCareAnswers>): ElderCareAnswers => ({
  ...EMPTY_ELDER_CARE_ANSWERS,
  needsNursing: false,
  homePresence: "alone",
  caregiverGender: "any",
  ...patch,
});

describe("nurse-only elder care tasks", () => {
  it("offers injections and wound dressing for a nurse only", () => {
    expect(elderTasksForProvider(VISIT, "nurse")).toEqual(expect.arrayContaining(NURSE_ONLY));
    for (const type of ["companion", null, undefined] as const)
      for (const task of NURSE_ONLY) expect(elderTasksForProvider(VISIT, type)).not.toContain(task);
  });

  it("offers bp, sugar and medications to a companion under daily care, with the reminders", () => {
    expect(elderTasksForProvider(DAILY, "companion")).toEqual([
      "meals",
      "hygiene",
      "mobility",
      "bp",
      "sugar",
      "medications",
      "medication_reminders",
      "companionship",
    ]);
  });

  it("a selected nursing task means yes, and no cannot win over it", () => {
    for (const task of NURSE_ONLY)
      for (const needsNursing of [false, null, true]) {
        const a = answers({ needsNursing, tasks: [task] });
        expect(settleElderCareAnswers(a, VISIT, "nurse").needsNursing).toBe(true);
        expect(nursingAnswerLocked(a, VISIT, "nurse")).toBe(true);
        expect(buildElderCareDetails(a, VISIT, "nurse")).toMatchObject({
          needs_nursing: true,
          tasks: [task],
        });
      }
    expect(nursingAnswerLocked(answers({ tasks: ["bp"] }), VISIT, "nurse")).toBe(false);
    expect(settleElderCareAnswers(answers({ tasks: ["bp"] }), VISIT, "nurse").needsNursing).toBe(
      false,
    );
  });

  it("never sends a nursing task to a companion or an unknown type", () => {
    for (const type of ["companion", null] as const) {
      const a = answers({ tasks: ["injections", "wound_dressing", "bp"] });
      expect(buildElderCareDetails(a, VISIT, type).tasks).toEqual(["bp"]);
      expect(
        elderCareAnswersReady(answers({ tasks: ["injections"], needsNursing: true }), VISIT, type),
      ).toBe(false);
    }
  });

  it("a task picked for one service does not leak into the next one", () => {
    const a = answers({ tasks: ["injections", "vitals"] });
    const settled = settleElderCareAnswers(a, DAILY, "nurse");
    expect(settled.tasks).toEqual([]);
    expect(elderCareAnswersReady(a, DAILY, "nurse")).toBe(false);
  });

  it("a companion is never ready for the home nursing visit", () => {
    expect(elderCareAnswersReady(answers({ tasks: ["bp"] }), VISIT, "companion")).toBe(false);
    expect(elderCareAnswersReady(answers({ tasks: ["bp"] }), DAILY, "companion")).toBe(true);
    expect(elderCareAnswersReady(answers({ tasks: ["bp"] }), VISIT, "nurse")).toBe(true);
  });

  it("keeps the same object when nothing changes", () => {
    const a = answers({ tasks: ["bp"] });
    expect(settleElderCareAnswers(a, VISIT, "nurse")).toBe(a);
  });

  it("a companion never shows injections or wounds as skills", () => {
    const skills = ["injections", "wounds", "dementia"];
    expect(elderSkillsForCareType(skills, "companion")).toEqual(["dementia"]);
    expect(elderSkillsForCareType(skills, "nurse")).toEqual(skills);
  });
});

describe("elder care recipients", () => {
  it("lists adults only, never children", () => {
    const members = [
      { id: "child", date_of_birth: "2020-01-01" },
      { id: "baby", date_of_birth: "2026-10-01" },
      { id: "mother", date_of_birth: "1950-01-01" },
    ];
    expect(eligibleElderRecipients(members).map((m) => m.id)).toEqual(["mother"]);
  });
});

describe("nurse labels follow the provider's gender", () => {
  const text = (locale: unknown, key: string) =>
    key.split(".").reduce((node, part) => (node as Record<string, unknown>)?.[part], locale);

  it("says licensed nurse in the right form, and guesses nothing when it is unknown", () => {
    const label = (locale: unknown, gender: string | null) =>
      text(locale, elderCareLicensedLabelKey(gender));
    expect(label(ar, "female")).toBe("ممرضة مرخصة");
    expect(label(ar, "male")).toBe("ممرض مرخص");
    expect(label(ar, null)).toBe("ممرض مرخص");
    for (const gender of ["female", "male", null]) expect(label(en, gender)).toBe("Licensed nurse");
  });

  it("the website card takes the gender from the profile, never a fixed one", () => {
    const gender = (avatar_style: string | null) =>
      toUIProvider({ id: "p", profile: { full_name: "A", avatar_style } }).gender;
    expect(gender("male")).toBe("male");
    expect(gender("female")).toBe("female");
    expect(gender(null)).toBeNull();
  });
});
