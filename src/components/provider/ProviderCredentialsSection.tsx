import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BadgeCheck, BriefcaseBusiness, GraduationCap } from "lucide-react";
import { AutoTranslatedNote } from "@/components/translation/TranslatedText";
import { usePublicCredentials } from "@/lib/db/credential-queries";
import { yearRange } from "@/lib/provider/credentials";
import {
  CREDENTIAL_TRANSLATED_FIELDS,
  credentialDisplay,
  type CredentialEntityType,
} from "@/lib/provider/credentialText";
import { currentLang } from "@/lib/i18n";
import {
  translationKey,
  useTextTranslations,
  type TranslationMap,
} from "@/lib/translation/useTextTranslations";
import type { TextLang } from "@/lib/translation/textLanguage";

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
    <li className="flex items-start gap-3">
      {icon}
      <div className="min-w-0">
        {children(text)}
        {display.isTranslated ? (
          <AutoTranslatedNote
            showingOriginal={showOriginal}
            onToggle={() => setShowOriginal((v) => !v)}
          />
        ) : null}
      </div>
    </li>
  );
}

/**
 * Public tutor profile: education, experience and admin-verified certificates,
 * in the reader's language. Renders nothing while loading, on error, or when
 * the provider added none.
 */
export function ProviderCredentialsSection({
  providerId,
  className = "space-y-4 rounded-3xl bg-white p-6 shadow-sm",
}: {
  providerId: string | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  const lang: TextLang = currentLang() === "ar" ? "ar" : "en";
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
    <section className={className} aria-label={t("providerCredentials.admin.title")}>
      {d.certificates.length ? (
        <div className="space-y-2">
          <h2 className="text-pro-18 font-extrabold">
            {t("providerCredentials.profile.certificates")}
          </h2>
          <ul className="space-y-2">
            {d.certificates.map((c) => (
              <CredentialItem
                key={c.id}
                entityType="provider_certificate"
                id={c.id}
                values={{ title: c.title }}
                translations={certificateT.data}
                lang={lang}
                icon={<BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />}
              >
                {(text) => (
                  <>
                    <p className="font-bold">{text.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {c.issuer}
                      {c.issued_year ? ` · ${c.issued_year}` : ""}
                    </p>
                    <p className="text-xs font-bold text-success">
                      {t("providerCredentials.certificates.verifiedBadge")}
                    </p>
                  </>
                )}
              </CredentialItem>
            ))}
          </ul>
        </div>
      ) : null}
      {d.education.length ? (
        <div className="space-y-2">
          <h2 className="text-pro-18 font-extrabold">
            {t("providerCredentials.profile.education")}
          </h2>
          <ul className="space-y-2">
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
                  icon={
                    <GraduationCap
                      className="mt-0.5 h-5 w-5 shrink-0 text-brand-text"
                      aria-hidden
                    />
                  }
                >
                  {(text) => (
                    <>
                      <p className="font-bold">
                        {text.degree}
                        {text.field_of_study ? ` · ${text.field_of_study}` : ""}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {e.institution}
                        {years ? ` · ${years}` : ""}
                      </p>
                    </>
                  )}
                </CredentialItem>
              );
            })}
          </ul>
        </div>
      ) : null}
      {d.experience.length ? (
        <div className="space-y-2">
          <h2 className="text-pro-18 font-extrabold">
            {t("providerCredentials.profile.experience")}
          </h2>
          <ul className="space-y-2">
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
                  icon={
                    <BriefcaseBusiness
                      className="mt-0.5 h-5 w-5 shrink-0 text-brand-text"
                      aria-hidden
                    />
                  }
                >
                  {(text) => (
                    <>
                      <p className="font-bold">{text.role_title}</p>
                      <p className="text-sm text-muted-foreground">
                        {w.place}
                        {years ? ` · ${years}` : ""}
                      </p>
                      {text.description ? (
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                          {text.description}
                        </p>
                      ) : null}
                    </>
                  )}
                </CredentialItem>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
