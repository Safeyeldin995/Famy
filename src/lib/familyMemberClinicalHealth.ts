/** Fields that need explicit health-data consent (PDPL) before save. */

export type FamilyMemberClinicalShape = {
  allergies?: string | null;
  medical_notes?: string | null;
  medicalNotes?: string | null;
  elder_conditions_text?: string | null;
  elder_conditions?: unknown;
  medications?: string | null;
  doctor_name?: string | null;
  doctor_phone?: string | null;
};

function hasText(value: string | null | undefined): boolean {
  return !!value?.trim();
}

function hasElderConditions(value: unknown): boolean {
  if (value == null) return false;
  if (Array.isArray(value)) {
    return value.some((x) => typeof x === "string" && x.trim().length > 0);
  }
  if (typeof value === "string") return value.trim().length > 0;
  return false;
}

export function hasFamilyMemberClinicalHealthData(v: FamilyMemberClinicalShape): boolean {
  return (
    hasText(v.allergies) ||
    hasText(v.medical_notes) ||
    hasText(v.medicalNotes) ||
    hasText(v.elder_conditions_text) ||
    hasElderConditions(v.elder_conditions) ||
    hasText(v.medications) ||
    hasText(v.doctor_name) ||
    hasText(v.doctor_phone)
  );
}

/** Guardian re-checked the box, or a prior consent timestamp is already on file. */
export function clinicalHealthConsentSatisfied(
  v: FamilyMemberClinicalShape,
  consentGiven: boolean,
  existingConsentAt?: string | null,
): boolean {
  if (!hasFamilyMemberClinicalHealthData(v)) return true;
  return consentGiven || !!existingConsentAt;
}

export function clinicalHealthConsentAtForSave(
  v: FamilyMemberClinicalShape,
  consentGiven: boolean,
  existingConsentAt?: string | null,
): string | null {
  if (!hasFamilyMemberClinicalHealthData(v)) return null;
  if (consentGiven) return new Date().toISOString();
  if (existingConsentAt) return existingConsentAt;
  return null;
}
