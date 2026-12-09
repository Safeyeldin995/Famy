/** Deterministic synthetic email used as the auth identifier for a phone. */
export function authEmailForPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return `phone-${digits}@famio.local`;
}

/** True for phone-password accounts (not a reachable inbox). */
export function isSyntheticPhoneAuthEmail(email: string | null | undefined): boolean {
  if (!email?.trim()) return false;
  return /^phone-\d+@famio\.local$/i.test(email.trim());
}

export function isRealContactEmail(email: string | null | undefined): boolean {
  if (!email?.trim()) return false;
  return !isSyntheticPhoneAuthEmail(email);
}
