import { describe, expect, it } from "vitest";
import {
  confirmedTeachingAudience,
  isLanguageSubjectCode,
  languagesNeedingAudience,
} from "../teachingAudience";

const lang = (overrides: Record<string, unknown> = {}) => ({
  service_id: "svc-lang",
  subject_id: "sub-en",
  status: "pending",
  learner_audience: "all",
  learner_audience_confirmed: false,
  subject: { code: "lang_english" },
  ...overrides,
});

describe("teaching audience (#632)", () => {
  it("knows a language subject by its code", () => {
    expect(isLanguageSubjectCode("lang_english")).toBe(true);
    expect(isLanguageSubjectCode("quran_tajweed")).toBe(false);
    expect(isLanguageSubjectCode(null)).toBe(false);
  });

  it("has no chosen audience while the row is still on the silent default", () => {
    expect(confirmedTeachingAudience([lang()], "svc-lang", "sub-en")).toBeNull();
  });

  it("returns the audience the tutor chose, including «الاتنين»", () => {
    expect(
      confirmedTeachingAudience(
        [lang({ learner_audience: "all", learner_audience_confirmed: true })],
        "svc-lang",
        "sub-en",
      ),
    ).toBe("all");
    expect(
      confirmedTeachingAudience(
        [lang({ learner_audience: "kids", learner_audience_confirmed: true })],
        "svc-lang",
        "sub-en",
      ),
    ).toBe("kids");
  });

  it("flags a language whose rows are all on the silent default, once per language", () => {
    const rows = [lang({ level: "a1" }), lang({ level: "a2" })];
    expect(languagesNeedingAudience(rows)).toHaveLength(1);
  });

  it("does not flag a chosen language, a non-language subject, a rejected row or unloaded data", () => {
    expect(languagesNeedingAudience([lang({ learner_audience_confirmed: true })])).toHaveLength(0);
    expect(
      languagesNeedingAudience([lang({ subject: { code: "quran_hifz" } })]),
    ).toHaveLength(0);
    expect(languagesNeedingAudience([lang({ status: "rejected" })])).toHaveLength(0);
    expect(
      languagesNeedingAudience([lang({ learner_audience_confirmed: undefined })]),
    ).toHaveLength(0);
  });
});
