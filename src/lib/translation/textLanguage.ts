/**
 * Language helpers for provider-written text (bio, notes, reviews).
 *
 * Providers often type Arabic into the "English" bio box and the other way
 * round, so the language is always detected from the text itself, never from
 * the column it was saved in.
 *
 * The mobile app imports this file through the `@shared` alias.
 */

export type TextLang = "ar" | "en";

const ARABIC_LETTER = /[\u0621-\u064A\u066E-\u06D3\u06FA-\u06FF\u0750-\u077F\u08A0-\u08C9]/g;
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/g;

/** Arabic or English by letter count; null when the text has no letters. */
export function detectTextLang(text: string | null | undefined): TextLang | null {
  if (!text) return null;
  const arabic = text.match(ARABIC_LETTER)?.length ?? 0;
  const latin = text.match(LATIN_LETTER)?.length ?? 0;
  if (arabic === 0 && latin === 0) return null;
  return arabic >= latin ? "ar" : "en";
}

export type AuthoredText = string | null | undefined | { ar?: string | null; en?: string | null };

interface Candidate {
  text: string;
  lang: TextLang | null;
  column: TextLang | null;
}

function candidatesOf(authored: AuthoredText): Candidate[] {
  if (authored == null) return [];
  if (typeof authored === "string") {
    const text = authored.trim();
    return text ? [{ text, lang: detectTextLang(text), column: null }] : [];
  }
  const out: Candidate[] = [];
  for (const column of ["ar", "en"] as const) {
    const text = (authored[column] ?? "").trim();
    if (!text || out.some((c) => c.text === text)) continue;
    out.push({ text, lang: detectTextLang(text), column });
  }
  return out;
}

export interface DisplayText {
  /** What to show the viewer. Empty string when there is nothing. */
  text: string;
  /** True when `text` is a machine translation. */
  isTranslated: boolean;
  /** The provider's own words (shown by «عرض النص الأصلي»). */
  original: string;
}

/**
 * Pick what a viewer reading in `viewerLang` should see:
 * 1. text the provider wrote in the viewer's language;
 * 2. else the auto-translation into the viewer's language, if one exists;
 * 3. else the provider's original text.
 */
export function resolveDisplayText(
  authored: AuthoredText,
  translation: string | null | undefined,
  viewerLang: TextLang,
): DisplayText {
  const candidates = candidatesOf(authored);
  if (candidates.length === 0) return { text: "", isTranslated: false, original: "" };

  const inViewerLang =
    candidates.find((c) => c.lang === viewerLang && c.column === viewerLang) ??
    candidates.find((c) => c.lang === viewerLang);
  if (inViewerLang) {
    return { text: inViewerLang.text, isTranslated: false, original: inViewerLang.text };
  }

  // Prefer the original whose column matches its language, then the longest.
  const original = [...candidates].sort((a, b) => {
    const aMatch = a.lang !== null && a.lang === a.column ? 1 : 0;
    const bMatch = b.lang !== null && b.lang === b.column ? 1 : 0;
    return bMatch - aMatch || b.text.length - a.text.length;
  })[0];

  const translated = (translation ?? "").trim();
  // Text with no letters (only digits/emoji) reads the same in both languages.
  if (translated && original.lang !== null) {
    return { text: translated, isTranslated: true, original: original.text };
  }
  return { text: original.text, isTranslated: false, original: original.text };
}

/** True when the viewer would be reading text that is not in their language. */
export function needsTranslation(text: string | null | undefined, viewerLang: TextLang): boolean {
  const lang = detectTextLang(text);
  return lang !== null && lang !== viewerLang;
}
