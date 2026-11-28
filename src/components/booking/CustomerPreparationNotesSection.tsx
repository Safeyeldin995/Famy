import { preparationNotesForDisplay } from "@/lib/provider/preparationNotes";
import { useTranslation } from "react-i18next";
import { TranslatedText } from "@/components/translation/TranslatedText";
import { translationKey, useTextTranslations } from "@/lib/translation/useTextTranslations";

type Props = {
  notes: string | null | undefined;
  /** provider_services.id: lets the notes show in the reader's language. */
  providerServiceId?: string | null;
  className?: string;
};

export function CustomerPreparationNotesSection({
  notes,
  providerServiceId,
  className = "",
}: Props) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("en") ? "en" : "ar";
  const text = preparationNotesForDisplay(notes);
  const translations = useTextTranslations(
    "provider_service",
    text && providerServiceId ? [providerServiceId] : [],
    lang,
  );
  if (!text) return null;
  return (
    <section className={`rounded-2xl border border-border/60 bg-surface-2/50 p-4 ${className}`}>
      <h3 className="text-pro-12 font-extrabold uppercase tracking-wider text-muted-foreground">
        {t("customerPreparation.sectionTitle")}
      </h3>
      <div className="mt-2">
        <TranslatedText
          authored={text}
          translation={
            providerServiceId
              ? translations.data?.get(translationKey(providerServiceId, "preparation_notes"))
              : undefined
          }
          lang={lang}
          className="whitespace-pre-line text-pro-14 leading-relaxed text-foreground/90"
        />
      </div>
    </section>
  );
}
