/** Egyptian mobile confirmed by OTP (contact-phone flow or phone sign-up). */
export function isVerifiedContactPhone(input: {
  profilePhone: string | null | undefined;
  profilePhoneVerified?: boolean | null;
}): boolean {
  return !!input.profilePhone?.trim() && input.profilePhoneVerified !== false;
}

/**
 * Customer must finish OTP phone verification. Skips the gate when phone fields
 * were not passed into splash routing (provider/admin tests); applies when loaded
 * from the profile (null phone = OAuth/email still needs the step).
 */
export function needsCustomerPhoneVerification(input: {
  profilePhone?: string | null;
  profilePhoneVerified?: boolean | null;
}): boolean {
  if (input.profilePhoneVerified === false) return true;
  if (input.profilePhone === undefined && input.profilePhoneVerified === undefined) return false;
  return !input.profilePhone?.trim();
}

/** Whether an OAuth or email sign-in still needs a name and a verified phone. */
export function needsOAuthProfileCompletion(input: {
  profilePhone: string | null | undefined;
  profileFullName: string | null | undefined;
  profilePhoneVerified?: boolean | null;
  /** Ignored — every account needs a verified phone, not email alone. */
  contactEmail?: string | null | undefined;
}): boolean {
  if (!input.profileFullName?.trim()) return true;
  return !isVerifiedContactPhone(input);
}