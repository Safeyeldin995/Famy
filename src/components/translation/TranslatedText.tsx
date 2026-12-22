import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Languages } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  needsTranslation,
  resolveDisplayText,
  type AuthoredText,
  type TextLang,
} from "@/lib/translation/textLanguage";

/** «مترجم تلقائي» plus the original/translation toggle. */
export function AutoTranslatedNote({
  showingOriginal,
  onToggle,
}: {
  showingOriginal: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-pro-12 text-muted-foreground">
      {!showingOriginal ? (
        <span className="inline-flex items-center gap-1">
          <Languages className="h-3.5 w-3.5" aria-hidden />
          {t("autoTranslate.label")}
        </span>
      ) : null}
      <button
        type="button"
        onClick={onToggle}
        className="font-bold text-brand-text underline-offset-2 hover:underline focus-visible:underline"
      >
        {showingOriginal ? t("autoTranslate.showTranslation") : t("autoTranslate.showOriginal")}
      </button>
    </span>
  );
}

/**
 * Provider-written text in the viewer's language. Shows the auto-translation
 * (marked «مترجم تلقائي») when the provider wrote in the other language, with
 * «عرض النص الأصلي» to see their own words.
 */
export function TranslatedText({
  authored,
  translation,
  lang,
  className,
  fallback,
}: {
  authored: AuthoredText;
  translation: string | null | undefined;
  lang: TextLang;
  className?: string;
  fallback?: string;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const display = resolveDisplayText(authored, translation, lang);
  if (!display.text) return fallback ? <p className={className}>{fallback}</p> : null;

  const text = display.isTranslated && showOriginal ? display.original : display.text;
  return (
    <div>
      <p className={className} lang={display.isTranslated && !showOriginal ? lang : undefined}>
        {text}
      </p>
      {display.isTranslated ? (
        <AutoTranslatedNote
          showingOriginal={showOriginal}
          onToggle={() => setShowOriginal((v) => !v)}
        />
      ) : null}
    </div>
  );
}

type ReviewField = "comment" | "provider_reply";

async function requestReviewTranslation(
  reviewId: string,
  field: ReviewField,
  lang: TextLang,
): Promise<string> {
  // #600: signed-in readers only.
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("sign_in_required");
  const response = await fetch("/api/translations/review", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ reviewId, field, lang }),
  });
  if (response.status === 401) throw new Error("sign_in_required");
  const body = (await response.json().catch(() => null)) as { ok?: boolean; text?: string } | null;
  if (!response.ok || !body?.ok || !body.text) throw new Error("translation_failed");
  return body.text;
}

/**
 * A customer review in its original words, with an optional «ترجم» tap when
 * it is written in the other language.
 */
export function TranslatableReviewText({
  reviewId,
  field = "comment",
  text,
  lang,
  cachedTranslation,
  className,
}: {
  reviewId: string;
  field?: ReviewField;
  text: string;
  lang: TextLang;
  cachedTranslation?: string | null;
  className?: string;
}) {
  const { t } = useTranslation();
  const [translated, setTranslated] = useState<string | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "error" | "signIn">("idle");

  const canTranslate = needsTranslation(text, lang);
  const translation = translated ?? cachedTranslation ?? null;
  const shown = showTranslation && translation ? translation : text;

  async function onTranslate() {
    if (translation) {
      setShowTranslation(true);
      return;
    }
    setState("loading");
    try {
      setTranslated(await requestReviewTranslation(reviewId, field, lang));
      setShowTranslation(true);
      setState("idle");
    } catch (error) {
      setState(error instanceof Error && error.message === "sign_in_required" ? "signIn" : "error");
    }
  }

  return (
    <div>
      <p className={className} lang={showTranslation && translation ? lang : undefined}>
        {shown}
      </p>
      {canTranslate ? (
        <span className="mt-1 flex flex-wrap items-center gap-x-2 text-pro-12 text-muted-foreground">
          {showTranslation && translation ? (
            <>
              <span className="inline-flex items-center gap-1">
                <Languages className="h-3.5 w-3.5" aria-hidden />
                {t("autoTranslate.label")}
              </span>
              <button
                type="button"
                onClick={() => setShowTranslation(false)}
                className="font-bold text-brand-text underline-offset-2 hover:underline focus-visible:underline"
              >
                {t("autoTranslate.showOriginal")}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void onTranslate()}
              disabled={state === "loading"}
              aria-busy={state === "loading"}
              className="inline-flex items-center gap-1 font-bold text-brand-text underline-offset-2 hover:underline focus-visible:underline disabled:opacity-60"
            >
              <Languages className="h-3.5 w-3.5" aria-hidden />
              {state === "loading" ? t("autoTranslate.translating") : t("autoTranslate.translate")}
            </button>
          )}
          {state === "error" || state === "signIn" ? (
            <span role="status" className="text-destructive">
              {state === "signIn"
                ? t("autoTranslate.signInToTranslate")
                : t("autoTranslate.failed")}
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
