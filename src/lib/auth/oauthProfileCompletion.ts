/** Egyptian mobile confirmed by OTP (contact-phone flow or phone sign-up). */
export function isVerifiedContactPhone(input: {
  profilePhone: string | null | undefined;
  profilePhoneVerified?: boolean | null;
}): boolean {
  return !!input.profilePhone?.trim() && input.profilePhoneVerified !== false;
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