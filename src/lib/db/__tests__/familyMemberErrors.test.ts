import { describe, expect, it } from "vitest";
import { familyMemberErrorMessageKey } from "@/lib/db/familyMemberErrors";
import {
  emptyFamilyMemberFormValue,
  familyMemberFormValueToInput,
} from "@/components/famio/FamilyMemberForm";

describe("familyMemberErrorMessageKey", () => {
  it("maps phone format trigger errors to invalidPhone", () => {
    expect(
      familyMemberErrorMessageKey({
        code: "23514",
        message: "Phone number must be in a valid international format.",
      }),
    ).toBe("validation.invalidPhone");
  });

  it("maps emergency contact required before broader emergency phone rules", () => {
    expect(
      familyMemberErrorMessageKey({
        code: "23514",
        message: "Emergency contact phone is required when emergency contact name is set.",
      }),
    ).toBe("familyMembers.emergencyPhoneRequired");
  });

  it("maps invalid emergency contact phone format to invalidPhone", () => {
    expect(
      familyMemberErrorMessageKey({
        code: "23514",
        message: "Emergency contact phone number must be in a valid international format.",
      }),
    ).toBe("validation.invalidPhone");
  });

  it("maps future DOB trigger errors", () => {
    expect(
      familyMemberErrorMessageKey({
        code: "23514",
        message: "Date of birth cannot be in the future.",
      }),
    ).toBe("familyMembers.dobFuture");
  });

  it("maps clinical health consent trigger errors", () => {
    expect(
      familyMemberErrorMessageKey({
        code: "23514",
        message: "FAMILY_MEMBER_HEALTH_CONSENT_REQUIRED: Health data requires guardian consent.",
      }),
    ).toBe("familyMembers.healthConsentRequired");
  });
});

describe("familyMemberFormValueToInput", () => {
  it("normalizes optional local phone to E.164 for persistence", () => {
    const input = familyMemberFormValueToInput(
      {
        ...emptyFamilyMemberFormValue(),
        fullName: "Layla",
        relationship: "daughter",
        dateOfBirth: "2020-01-15",
        phone: "01012345678",
      },
      false,
    );
    expect(input.phone).toBe("+201012345678");
  });

  it("normalizes Arabic-Indic phone digits before persistence", () => {
    const arabic = "٠١٠١٢٣٤٥٦٧٨";
    const input = familyMemberFormValueToInput(
      {
        ...emptyFamilyMemberFormValue(),
        fullName: "Layla",
        relationship: "daughter",
        dateOfBirth: "2020-01-15",
        phone: arabic,
      },
      false,
    );
    expect(input.phone).toBe("+201012345678");
  });

  it("preserves existing clinical consent when editing without re-checking", () => {
    const existing = "2025-01-01T00:00:00.000Z";
    const input = familyMemberFormValueToInput(
      {
        ...emptyFamilyMemberFormValue(),
        fullName: "Layla",
        relationship: "daughter",
        dateOfBirth: "2020-01-15",
        allergies: "nuts",
      },
      false,
      existing,
    );
    expect(input.clinical_health_consent_at).toBe(existing);
  });

  it("clears relationship_other when relationship is not other", () => {
    const input = familyMemberFormValueToInput(
      {
        ...emptyFamilyMemberFormValue(),
        fullName: "Layla",
        relationship: "daughter",
        dateOfBirth: "2020-01-15",
        relationshipOther: "should drop",
      },
      false,
    );
    expect(input.relationship_other).toBeNull();
  });
});
