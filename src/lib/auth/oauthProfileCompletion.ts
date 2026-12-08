import { isRealContactEmail } from "./authEmail";

/** Whether an OAuth or email sign-in still needs name plus a verified phone or a real email. */
export function needsOAuthProfileCompletion(input: {
  profilePhone: string | null | undefined;
  profileFullName: string | null | undefined;
  profilePhoneVerified?: boolean | null;
  contactEmail?: string | null | undefined;
}): boolean {
  if (!input.profileFullName?.trim()) return true;
  const phoneOk =
    !!input.profilePhone?.trim() && input.profilePhoneVerified !== false;
  if (phoneOk) return false;
  if (isRealContactEmail(input.contactEmail)) return false;
  return true;
}