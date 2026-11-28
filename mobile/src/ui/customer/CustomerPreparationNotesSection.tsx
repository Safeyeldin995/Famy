import { preparationNotesForDisplay } from "@shared/provider/preparationNotes";
import { space } from "../theme";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Text } from "@/ui/Text";
import { ui } from "@/ui/Page";
import { TranslatedText } from "@/ui/translation/TranslatedText";
import { appTextLang, translationKey, useTextTranslations } from "@/lib/textTranslations";

type Props = {
  notes: string | null | undefined;
  /** provider_services.id: lets the notes show in the reader's language. */
  providerServiceId?: string | null;
};

export function CustomerPreparationNotesSection({ notes, providerServiceId }: Props) {
  const { t, i18n } = useTranslation();
  const lang = appTextLang(i18n.language);
  const text = preparationNotesForDisplay(notes);
  const translations = useTextTranslations(
    "provider_service",
    text && providerServiceId ? [providerServiceId] : [],
    lang,
  );
  if (!text) return null;
  return (
    <View style={[ui.card, { marginTop: space.md, gap: space.sm }]}>
      <Text size="sm" weight="bold" tone="muted">
        {t("customerPreparation.sectionTitle")}
      </Text>
      <TranslatedText
        authored={text}
        translation={
          providerServiceId
            ? translations.data?.get(translationKey(providerServiceId, "preparation_notes"))
            : undefined
        }
        lang={lang}
        style={{ lineHeight: 22 }}
      />
    </View>
  );
}
