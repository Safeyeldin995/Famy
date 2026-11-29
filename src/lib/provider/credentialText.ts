/**
 * Which credential fields are auto-translated, and how one credential row is
 * shown in the reader's language. Shared by the website and the mobile app
 * (imported there as @shared/provider/credentialText).
 *
 * Proper names are never translated: education institution, workplace and
 * certificate issuer stay exactly as the provider wrote them.
 * Matches migration 20261129090000_translate_provider_credentials.sql.
 */
import { resolveDisplayText, type TextLang } from "../translation/textLanguage";

export const CREDENTIAL_TRANSLATED_FIELDS = {
  provider_education: ["degree", "field_of_study"],
  provider_experience: ["role_title", "description"],
  provider_certificate: ["title"],
} as const;

export type CredentialEntityType = keyof typeof CREDENTIAL_TRANSLATED_FIELDS;

export interface CredentialDisplay {
  /** Field -> text in the reader's language (translation when one exists). */
  translated: Record<string, string>;
  /** Field -> the provider's own words. */
  original: Record<string, string>;
  /** True when at least one field is a machine translation. */
  isTranslated: boolean;
}

/**
 * Resolve every translatable field of one credential row at once, so the row
 * gets a single «مترجم تلقائي» note and one «عرض النص الأصلي» toggle.
 */
export function credentialDisplay(
  values: Record<string, string | null | undefined>,
  fields: readonly string[],
  translationOf: (field: string) => string | null | undefined,
  lang: TextLang,
): CredentialDisplay {
  const out: CredentialDisplay = { translated: {}, original: {}, isTranslated: false };
  for (const field of fields) {
    const display = resolveDisplayText(values[field], translationOf(field), lang);
    out.translated[field] = display.text;
    out.original[field] = display.original;
    if (display.isTranslated) out.isTranslated = true;
  }
  return out;
}
