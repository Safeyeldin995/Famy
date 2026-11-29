import { useState } from "react";
import { Pressable, View, type TextStyle } from "react-native";
import { useTranslation } from "react-i18next";
import {
  needsTranslation,
  resolveDisplayText,
  type AuthoredText,
  type TextLang,
} from "@shared/translation/textLanguage";
import { requestReviewTranslation } from "@/lib/textTranslations";
import { Text } from "@/ui/Text";
import { space } from "@/ui/theme";

function NoteRow({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: space.sm,
        marginTop: space.xs,
      }}
    >
      {children}
    </View>
  );
}

function LinkButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled), busy: Boolean(disabled) }}
      hitSlop={8}
      style={{ minHeight: 32, justifyContent: "center", opacity: disabled ? 0.6 : 1 }}
    >
      <Text size="sm" weight="bold" tone="brand">
        {label}
      </Text>
    </Pressable>
  );
}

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
    <NoteRow>
      {!showingOriginal ? (
        <Text size="sm" tone="muted">
          {t("autoTranslate.label")}
        </Text>
      ) : null}
      <LinkButton
        label={
          showingOriginal ? t("autoTranslate.showTranslation") : t("autoTranslate.showOriginal")
        }
        onPress={onToggle}
      />
    </NoteRow>
  );
}

/**
 * Provider-written text in the reader's language. Shows the auto-translation
 * (marked «مترجم تلقائي») when the provider wrote in the other language, with
 * «عرض النص الأصلي» to see their own words.
 */
export function TranslatedText({
  authored,
  translation,
  lang,
  style,
  numberOfLines,
  fallback,
}: {
  authored: AuthoredText;
  translation: string | null | undefined;
  lang: TextLang;
  style?: TextStyle;
  numberOfLines?: number;
  fallback?: string;
}) {
  const { t } = useTranslation();
  const [showOriginal, setShowOriginal] = useState(false);
  const display = resolveDisplayText(authored, translation, lang);
  if (!display.text) return fallback ? <Text style={style}>{fallback}</Text> : null;
  const text = display.isTranslated && showOriginal ? display.original : display.text;
  return (
    <View>
      <Text style={style} numberOfLines={numberOfLines}>
        {text}
      </Text>
      {display.isTranslated ? (
        <NoteRow>
          {!showOriginal ? (
            <Text size="sm" tone="muted">
              {t("autoTranslate.label")}
            </Text>
          ) : null}
          <LinkButton
            label={
              showOriginal ? t("autoTranslate.showTranslation") : t("autoTranslate.showOriginal")
            }
            onPress={() => setShowOriginal((v) => !v)}
          />
        </NoteRow>
      ) : null}
    </View>
  );
}

/** A customer review in its own words, with «ترجم» when it is in the other language. */
export function TranslatableReviewText({
  reviewId,
  field = "comment",
  text,
  lang,
  style,
}: {
  reviewId: string;
  field?: "comment" | "provider_reply";
  text: string;
  lang: TextLang;
  style?: TextStyle;
}) {
  const { t } = useTranslation();
  const [translated, setTranslated] = useState<string | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "error" | "signIn">("idle");
  const canTranslate = needsTranslation(text, lang);

  async function onTranslate() {
    if (translated) {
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
    <View>
      <Text style={style}>{showTranslation && translated ? translated : text}</Text>
      {canTranslate ? (
        <NoteRow>
          {showTranslation && translated ? (
            <>
              <Text size="sm" tone="muted">
                {t("autoTranslate.label")}
              </Text>
              <LinkButton
                label={t("autoTranslate.showOriginal")}
                onPress={() => setShowTranslation(false)}
              />
            </>
          ) : (
            <LinkButton
              label={
                state === "loading" ? t("autoTranslate.translating") : t("autoTranslate.translate")
              }
              onPress={() => void onTranslate()}
              disabled={state === "loading"}
            />
          )}
          {state === "error" || state === "signIn" ? (
            <Text size="sm" tone="danger" accessibilityLiveRegion="polite">
              {state === "signIn"
                ? t("autoTranslate.signInToTranslate")
                : t("autoTranslate.failed")}
            </Text>
          ) : null}
        </NoteRow>
      ) : null}
    </View>
  );
}
