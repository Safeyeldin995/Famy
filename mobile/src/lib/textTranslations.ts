import { useQuery } from "@tanstack/react-query";
import type { TextLang } from "@shared/translation/textLanguage";
import { createTranslationLoader, type TranslationRow } from "@shared/translation/translationBatch";
import { appConfig, supabase } from "./supabase";

export type TranslatedEntityType =
  | "provider"
  | "provider_service"
  | "review"
  | "provider_education"
  | "provider_experience"
  | "provider_certificate"
  | "lesson_report";

/** `${entityId}:${field}` -> translated text in the reader's language. */
export type TranslationMap = Map<string, string>;

export function translationKey(entityId: string, field: string): string {
  return `${entityId}:${field}`;
}

export function appTextLang(language: string | undefined): TextLang {
  return language?.startsWith("en") ? "en" : "ar";
}

type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message?: string } | null }>;

/**
 * Auto-translations of provider-written text (web: src/lib/translation/useTextTranslations.ts).
 * Never blocks the screen: while loading or on error the original text shows.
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

/** «ترجم» on a review: translated once on the server, then cached. */
export async function requestReviewTranslation(
  reviewId: string,
  field: "comment" | "provider_reply",
  lang: TextLang,
): Promise<string> {
  // #600: signed-in readers only.
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("sign_in_required");
  const response = await fetch(
    `${appConfig.webOrigin.replace(/\/$/, "")}/api/translations/review`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ reviewId, field, lang }),
    },
  );
  if (response.status === 401) throw new Error("sign_in_required");
  const body = (await response.json().catch(() => null)) as { ok?: boolean; text?: string } | null;
  if (!response.ok || !body?.ok || !body.text) throw new Error("translation_failed");
  return body.text;
}

const providerLoader = createTranslationLoader(async (ids, lang) => {
  const rpc = (supabase as unknown as { rpc: Rpc }).rpc.bind(supabase);
  const { data, error } = await rpc("get_text_translations", {
    p_entity_type: "provider",
    p_entity_ids: ids,
    p_lang: lang,
  });
  if (error) throw new Error("translations_failed");
  return (data ?? []) as TranslationRow[];
});

/** One provider's translated fields; cards rendered together share one request. */
export function useProviderTranslations(providerId: string | undefined, lang: TextLang) {
  return useQuery({
    enabled: Boolean(providerId),
    queryKey: ["text-translations-provider", providerId, lang],
    queryFn: () => providerLoader.load(providerId!, lang),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
