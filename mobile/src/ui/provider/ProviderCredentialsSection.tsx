import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { BadgeCheck, BriefcaseBusiness, GraduationCap } from "lucide-react-native";
import { yearRange } from "@shared/provider/credentials";
import {
  CREDENTIAL_TRANSLATED_FIELDS,
  credentialDisplay,
  type CredentialEntityType,
} from "@shared/provider/credentialText";
import type { TextLang } from "@shared/translation/textLanguage";
import { usePublicCredentials } from "@/lib/provider/credentialQueries";
import {
  appTextLang,
  translationKey,
  useTextTranslations,
  type TranslationMap,
} from "@/lib/textTranslations";
import { Text } from "@/ui/Text";
import { AutoTranslatedNote } from "@/ui/translation/TranslatedText";
import { colors, space } from "@/ui/theme";

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm, marginTop: space.sm }}>
      <Text size="lg" weight="heavy">
        {title}
      </Text>
      {children}
    </View>
  );
}

/**
 * One credential row in the reader's language. Translated fields share one
 * «مترجم تلقائي» note and one «عرض النص الأصلي» toggle; names are never translated.
 */
function CredentialItem({
  entityType,
  id,
  values,
  translations,
  lang,
  icon,
  children,
}: {
  entityType: CredentialEntityType;
  id: string;
  values: Record<string, string | null | undefined>;
  translations: TranslationMap | undefined;
  lang: TextLang;
  icon: ReactNode;
  children: (text: Record<string, string>) => ReactNode;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const display = credentialDisplay(
    values,
    CREDENTIAL_TRANSLATED_FIELDS[entityType],
    (field) => translations?.get(translationKey(id, field)),
    lang,
  );
  const text = display.isTranslated && showOriginal ? display.original : display.translated;
  return (
    <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start" }}>
      {icon}
      <View style={{ flex: 1, gap: 2 }}>
        {children(text)}
        {display.isTranslated ? (
          <AutoTranslatedNote
            showingOriginal={showOriginal}
            onToggle={() => setShowOriginal((v) => !v)}
          />
        ) : null}
      </View>
    </View>
  );
}

/**
 * Public tutor profile: education, experience and admin-verified certificates,
 * in the reader's language. Hidden when empty.
 */
export function ProviderCredentialsSection({ providerId }: { providerId: string | undefined }) {
  const { t, i18n } = useTranslation();
  const lang = appTextLang(i18n.language);
  const q = usePublicCredentials(providerId);
  const d = q.data;
  const educationT = useTextTranslations(
    "provider_education",
    d?.education.map((e) => e.id) ?? [],
    lang,
  );
  const experienceT = useTextTranslations(
    "provider_experience",
    d?.experience.map((w) => w.id) ?? [],
    lang,
  );
  const certificateT = useTextTranslations(
    "provider_certificate",
    d?.certificates.map((c) => c.id) ?? [],
    lang,
  );
  if (!d || (!d.education.length && !d.experience.length && !d.certificates.length)) return null;
  const present = t("providerCredentials.present");
  return (
    <>
      {d.certificates.length ? (
        <Block title={t("providerCredentials.profile.certificates")}>
          {d.certificates.map((c) => (
            <CredentialItem
              key={c.id}
              entityType="provider_certificate"
              id={c.id}
              values={{ title: c.title }}
              translations={certificateT.data}
              lang={lang}
              icon={<BadgeCheck size={20} color={colors.success} />}
            >
              {(text) => (
                <>
                  <Text weight="bold">{text.title}</Text>
                  <Text size="sm" tone="muted">
                    {c.issuer}
                    {c.issued_year ? ` · ${c.issued_year}` : ""}
                  </Text>
                  <Text size="xs" weight="bold" tone="success">
                    {t("providerCredentials.certificates.verifiedBadge")}
                  </Text>
                </>
              )}
            </CredentialItem>
          ))}
        </Block>
      ) : null}
      {d.education.length ? (
        <Block title={t("providerCredentials.profile.education")}>
          {d.education.map((e) => {
            const years = yearRange(e.start_year, e.end_year, false, present);
            return (
              <CredentialItem
                key={e.id}
                entityType="provider_education"
                id={e.id}
                values={{ degree: e.degree, field_of_study: e.field_of_study }}
                translations={educationT.data}
                lang={lang}
                icon={<GraduationCap size={20} color={colors.brand} />}
              >
                {(text) => (
                  <>
                    <Text weight="bold">
                      {text.degree}
                      {text.field_of_study ? ` · ${text.field_of_study}` : ""}
                    </Text>
                    <Text size="sm" tone="muted">
                      {e.institution}
                      {years ? ` · ${years}` : ""}
                    </Text>
                  </>
                )}
              </CredentialItem>
            );
          })}
        </Block>
      ) : null}
      {d.experience.length ? (
        <Block title={t("providerCredentials.profile.experience")}>
          {d.experience.map((w) => {
            const years = yearRange(w.start_year, w.end_year, w.is_current, present);
            return (
              <CredentialItem
                key={w.id}
                entityType="provider_experience"
                id={w.id}
                values={{ role_title: w.role_title, description: w.description }}
                translations={experienceT.data}
                lang={lang}
                icon={<BriefcaseBusiness size={20} color={colors.brand} />}
              >
                {(text) => (
                  <>
                    <Text weight="bold">{text.role_title}</Text>
                    <Text size="sm" tone="muted">
                      {w.place}
                      {years ? ` · ${years}` : ""}
                    </Text>
                    {text.description ? <Text size="sm">{text.description}</Text> : null}
                  </>
                )}
              </CredentialItem>
            );
          })}
        </Block>
      ) : null}
    </>
  );
}
