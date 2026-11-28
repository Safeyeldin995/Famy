/**
 * Collects entity ids asked for in the same tick and fetches their
 * translations in one call, so a list of cards makes one request instead of one
 * per card. Framework-free; each client wires it to its own Supabase client.
 */
import type { TextLang } from "./textLanguage";

export interface TranslationRow {
  entity_id: string;
  field: string;
  translated_text: string;
}

export type FetchTranslationRows = (ids: string[], lang: TextLang) => Promise<TranslationRow[]>;

/** Resolves field -> translated text for one entity. */
export function createTranslationLoader(fetchRows: FetchTranslationRows, maxBatch = 200) {
  type Item = {
    id: string;
    lang: TextLang;
    resolve: (v: Record<string, string>) => void;
    reject: (e: unknown) => void;
  };
  let queue: Item[] = [];
  let scheduled = false;

  const flush = async () => {
    scheduled = false;
    const batch = queue;
    queue = [];
    for (const lang of ["ar", "en"] as const) {
      const items = batch.filter((item) => item.lang === lang);
      for (let i = 0; i < items.length; i += maxBatch) {
        const chunk = items.slice(i, i + maxBatch);
        try {
          const rows = await fetchRows([...new Set(chunk.map((item) => item.id))], lang);
          const byId = new Map<string, Record<string, string>>();
          for (const row of rows) {
            byId.set(row.entity_id, {
              ...(byId.get(row.entity_id) ?? {}),
              [row.field]: row.translated_text,
            });
          }
          for (const item of chunk) item.resolve(byId.get(item.id) ?? {});
        } catch (error) {
          for (const item of chunk) item.reject(error);
        }
      }
    }
  };

  return {
    load(id: string, lang: TextLang): Promise<Record<string, string>> {
      return new Promise((resolve, reject) => {
        queue.push({ id, lang, resolve, reject });
        if (!scheduled) {
          scheduled = true;
          setTimeout(() => void flush(), 0);
        }
      });
    },
  };
}
