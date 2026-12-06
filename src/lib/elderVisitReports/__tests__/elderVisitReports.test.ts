import { describe, expect, it } from "vitest";
import { emptyElderVisitDraft, validateElderVisitDraft } from "../elderVisitReports";

const validBase = () => ({
  ...emptyElderVisitDraft(),
  general_condition: "stable" as const,
});

describe("validateElderVisitDraft", () => {
  it("requires both blood pressure numbers or neither", () => {
    expect(
      validateElderVisitDraft({
        ...validBase(),
        blood_pressure_systolic: "120",
        blood_pressure_diastolic: "",
      }),
    ).toBe("elderVisitReport.invalid.bpPair");
    expect(
      validateElderVisitDraft({
        ...validBase(),
        blood_pressure_systolic: "",
        blood_pressure_diastolic: "80",
      }),
    ).toBe("elderVisitReport.invalid.bpPair");
    expect(
      validateElderVisitDraft({
        ...validBase(),
        blood_pressure_systolic: "120",
        blood_pressure_diastolic: "80",
      }),
    ).toBeNull();
    expect(validateElderVisitDraft(validBase())).toBeNull();
  });
});