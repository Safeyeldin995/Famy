import { memberAgeFromDate } from "../familyMemberAge";

export type BookingFamilyMember = {
  id: string;
  full_name?: string | null;
  date_of_birth?: string | null;
  is_active?: boolean | null;
  relationship?: string | null;
};

export function isElderCareCategorySlug(slug: string | null | undefined): boolean {
  return slug === "elderly-care";
}

export function familyMemberSelectableForElderCare(
  member: BookingFamilyMember,
): { ok: boolean; reason?: "missing_dob" | "too_young" } {
  if (!member.date_of_birth) return { ok: false, reason: "missing_dob" };
  const age = memberAgeFromDate(member.date_of_birth);
  if (!age || age.years < 18) return { ok: false, reason: "too_young" };
  return { ok: true };
}

/** Family members who can receive elder care. Children are never listed. */
export function eligibleElderRecipients<T extends BookingFamilyMember>(members: T[]): T[] {
  return members.filter((member) => familyMemberSelectableForElderCare(member).ok);
}

export function canContinueElderRecipient(
  forWhom: string,
  members: BookingFamilyMember[],
): boolean {
  const member = members.find((row) => row.id === forWhom);
  if (!member) return false;
  return familyMemberSelectableForElderCare(member).ok;
}