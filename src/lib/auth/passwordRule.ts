/**
 * The one password rule for Famy. Web uses it directly and the app through
 * `@shared/auth/passwordRule`. The server enforces the same rule through
 * `supabase/config.toml` (`minimum_password_length` and `password_requirements`)
 * and the same values must be set in the Production dashboard, see
 * docs/launch/activation.md. A test keeps both sides identical.
 */

export const PASSWORD_MIN_LENGTH = 8;

/**
 * Supabase `password_requirements` value that matches this rule: at least one
 * letter (a-z or A-Z) and at least one digit (0-9).
 */
export const PASSWORD_REQUIREMENTS = "letters_digits";

export type PasswordCheck = {
  longEnough: boolean;
  hasLetter: boolean;
  hasDigit: boolean;
  ok: boolean;
};

export function checkPassword(password: string): PasswordCheck {
  const longEnough = password.length >= PASSWORD_MIN_LENGTH;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  return { longEnough, hasLetter, hasDigit, ok: longEnough && hasLetter && hasDigit };
}

export function isPasswordValid(password: string): boolean {
  return checkPassword(password).ok;
}

/**
 * Makes a random server-side password follow the rule. Random base64url text
 * can, rarely, lack a letter or a digit, so a fixed letter and digit are added.
 */
export function withRequiredPasswordCharacters(random: string): string {
  return `${random}a1`;
}

/**
 * The i18n key explaining why a non-empty password fails the rule, or null when
 * it passes (or is still empty). Screens show it whenever their button is
 * disabled because of the rule.
 */
export function passwordRuleErrorKey(password: string): string | null {
  if (password.length === 0) return null;
  const c = checkPassword(password);
  if (c.ok) return null;
  if (!c.longEnough) return "auth.ruleLenStrong";
  return "auth.ruleLettersDigits";
}
