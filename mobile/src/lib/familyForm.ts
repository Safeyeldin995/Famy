import { normalizePhoneE164 } from "@shared/otp/normalizePhone";
import type { FamilyMemberInput } from "./queries";
import {
  birthDateForSave,
  memberAgeFromDate,
  memberMaxYears,
} from "@shared/familyMemberAge";
import {
  clinicalHealthConsentAtForSave,
  clinicalHealthConsentSatisfied,
  hasFamilyMemberClinicalHealthData,
} from "@shared/familyMemberClinicalHealth";

export { hasFamilyMemberClinicalHealthData } from "@shared/familyMemberClinicalHealth";

// Source: src/components/famio/FamilyMemberForm.tsx — pure validation/normalization.
export const relationships = [
  "spouse",
  "son",
  "daughter",
  "father",
  "mother",
  "sibling",
  "grandparent",
  "grandfather",
  "grandmother",
  "other",
] as const;

export const ELDER_MOBILITY = ["independent", "assisted", "wheelchair", "bedridden"] as const;
export function emptyMember(): FamilyMemberInput {
  return {
    full_name: "",
    relationship: "son",
    relationship_other: "",
    date_of_birth: "",
    gender: null,
    phone: "",
    allergies: "",
    medical_notes: "",
    access_notes: "",
    emergency_contact_name: "",
    emergency_contact_phone: "",
    education_curriculum_id: null,
    education_level_id: null,
    elder_mobility: null,
    elder_conditions_text: "",
    medications: "",
    doctor_name: "",
    doctor_phone: "",
  };
}
export type MemberInvalidReason =
  "name" | "age" | "relationship" | "phone" | "emergency" | "consent";

/** The first thing the parent still has to fix, so the message can say exactly what. */
export function memberInvalidReason(
  value: FamilyMemberInput,
  consent: boolean,
  today: string,
  existingClinicalHealthConsentAt?: string | null,
): MemberInvalidReason | null {
  const dob = value.date_of_birth;
  const age = memberAgeFromDate(dob, today);
  const date = new Date(`${dob}T12:00:00Z`);
  const dateValid =
    /^\d{4}-\d{2}-\d{2}$/.test(dob) &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === dob &&
    dob <= today;
  const phoneValid = (s?: string | null) =>
    !s?.trim() || /^\+\d{8,15}$/.test(normalizePhoneE164(s.trim()));
  if (!value.full_name.trim()) return "name";
  if (
    !relationships.includes(value.relationship) ||
    (value.relationship === "other" && !value.relationship_other?.trim())
  )
    return "relationship";
  if (!dateValid || !age || age.years > memberMaxYears(value.relationship)) return "age";
  if (!phoneValid(value.phone)) return "phone";
  if (
    !phoneValid(value.emergency_contact_phone) ||
    (!!value.emergency_contact_name?.trim() && !value.emergency_contact_phone?.trim())
  )
    return "emergency";
  if (!clinicalHealthConsentSatisfied(value, consent, existingClinicalHealthConsentAt)) {
    return "consent";
  }
  return null;
}

export function validMember(
  value: FamilyMemberInput,
  consent: boolean,
  today: string,
  existingClinicalHealthConsentAt?: string | null,
) {
  const dob = value.date_of_birth;
  const age = memberAgeFromDate(dob, today);
  const date = new Date(`${dob}T12:00:00Z`);
  const dateValid =
    /^\d{4}-\d{2}-\d{2}$/.test(dob) &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === dob &&
    dob <= today;
  const phoneValid = (s?: string | null) =>
    !s?.trim() || /^\+\d{8,15}$/.test(normalizePhoneE164(s.trim()));
  return (
    !!value.full_name.trim() &&
    dateValid &&
    !!age &&
    age.years <= memberMaxYears(value.relationship) &&
    relationships.includes(value.relationship) &&
    (value.relationship !== "other" || !!value.relationship_other?.trim()) &&
    phoneValid(value.phone) &&
    phoneValid(value.emergency_contact_phone) &&
    (!value.emergency_contact_name?.trim() || !!value.emergency_contact_phone?.trim()) &&
    clinicalHealthConsentSatisfied(value, consent, existingClinicalHealthConsentAt)
  );
}
export function memberInput(
  value: FamilyMemberInput,
  consent: boolean,
  existingClinicalHealthConsentAt?: string | null,
  originalDateOfBirth?: string | null,
): FamilyMemberInput & { clinical_health_consent_at: string | null } {
  return {
    ...value,
    date_of_birth: birthDateForSave(value.date_of_birth, originalDateOfBirth),
    date_of_birth_is_estimated: true,
    full_name: value.full_name.trim(),
    relationship_other: value.relationship === "other" ? value.relationship_other?.trim() : null,
    phone: value.phone?.trim() ? normalizePhoneE164(value.phone) : null,
    emergency_contact_phone: value.emergency_contact_phone?.trim()
      ? normalizePhoneE164(value.emergency_contact_phone)
      : null,
    doctor_phone: value.doctor_phone?.trim() ? normalizePhoneE164(value.doctor_phone) : null,
    clinical_health_consent_at: clinicalHealthConsentAtForSave(
      value,
      consent,
      existingClinicalHealthConsentAt,
    ),
  };
}
