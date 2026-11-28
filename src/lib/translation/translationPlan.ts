import { detectTextLang, type TextLang } from "./textLanguage";

/** Longest provider text we translate in one call (characters). */
export const MAX_SOURCE_CHARS = 3000;

export interface TranslationJob {
  entity_type: string;
  entity_id: string;
  field: string;
  /** {"ar": "...", "en": "..."} for bilingual columns, or {"text": "..."}. */
  source_texts: Record<string, unknown>;
  version: number | string;
  attempts: number;
  /** target_lang -> source_hash of the translation already stored. */
  existing_hashes: Record<string, unknown> | null;
}

export interface TranslationTask {
  targetLang: TextLang;
  sourceLang: TextLang;
  sourceText: string;
  sourceHash: string;
}

export interface TranslationPlan {
  /** Target languages that should keep a stored translation after this run. */
  keepLangs: TextLang[];
  /** Translations to (re)create now. */
  tasks: TranslationTask[];
}

export async function sourceHash(targetLang: TextLang, text: string): Promise<string> {
  const data = new TextEncoder().encode(`famy-translate-v1\n${targetLang}\n${text}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

interface Source {
  text: string;
  lang: TextLang;
}

function sourcesOf(job: TranslationJob): Source[] {
  const out: Source[] = [];
  for (const key of ["ar", "en", "text"]) {
    const raw = job.source_texts?.[key];
    if (typeof raw !== "string") continue;
    const text = raw.trim();
    if (!text || out.some((s) => s.text === text)) continue;
    const lang = detectTextLang(text);
    if (lang) out.push({ text, lang });
  }
  return out;
}

/**
 * Decide what to translate for one job.
 * A language the provider already wrote in needs no translation; any other
 * language gets a translation of the provider's longest text, unless an
 * up-to-date one (same source hash) is already stored.
 */
export async function planTranslation(job: TranslationJob): Promise<TranslationPlan> {
  const sources = sourcesOf(job);
  if (sources.length === 0) return { keepLangs: [], tasks: [] };

  const written = new Set(sources.map((s) => s.lang));
  const keepLangs = (["ar", "en"] as const).filter((lang) => !written.has(lang));
  const tasks: TranslationTask[] = [];

  for (const targetLang of keepLangs) {
    const source = sources
      .filter((s) => s.lang !== targetLang)
      .sort((a, b) => b.text.length - a.text.length)[0];
    if (!source) continue;
    const hash = await sourceHash(targetLang, source.text);
    if (job.existing_hashes?.[targetLang] === hash) continue;
    tasks.push({
      targetLang,
      sourceLang: source.lang,
      sourceText: source.text,
      sourceHash: hash,
    });
  }

  return { keepLangs: [...keepLangs], tasks };
}
