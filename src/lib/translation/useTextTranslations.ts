import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TextLang } from "./textLanguage";

export type TranslatedEntityType =
  | "provider"
  | "provider_service"
  | "review"
  | "provider_education"
  | "provider_experience"
  | "provider_certificate"
  | "lesson_report";

/** `${entityId}:${field}` -> translated text in the viewer's language. */
export type TranslationMap = Map<string, string>;

export function translationKey(entityId: string, field: string): string {
  return `${entityId}:${field}`;
}

type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message?: string } | null }>;

/**
 * Auto-translations of provider-written text into the viewer's language.
 * Never blocks the page: while loading or on error the original text shows.
 */
export function useTextTranslations(
  entityType: TranslatedEntityType,
  entityIds: ReadonlyArray<string | null | undefined>,
  lang: TextLang,
) {
  const ids = Array.from(new Set(entityIds.filter((id): id is string => Boolean(id)))).sort();
  return useQuery({
    queryKey: ["text-translations", entityType, lang, ids],
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async (): Promise<TranslationMap> => {
      const rpc = (supabase as unknown as { rpc: Rpc }).rpc.bind(supabase);
      const map: TranslationMap = new Map();
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await rpc("get_text_translations", {
          p_entity_type: entityType,
          p_entity_ids: ids.slice(i, i + 200),
          p_lang: lang,
        });
        if (error) throw new Error("translations_failed");
        for (const row of (data ?? []) as Array<{
          entity_id: string;
          field: string;
          translated_text: string;
        }>) {
          map.set(translationKey(row.entity_id, row.field), row.translated_text);
        }
      }
      return map;
    },
  });
}
