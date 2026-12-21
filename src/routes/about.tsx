import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Check, MapPin } from "lucide-react";
import { SiteLayout, SitePageHero, SiteSection } from "@/components/site/SiteLayout";
import { siteBody, siteContainer, sitePanel, siteSectionY } from "@/components/site/siteStyles";
import { siteHead, siteLanguage } from "@/lib/site/seo";
import { useServiceAreas } from "@/components/site/useServiceAreas";

export const Route = createFileRoute("/about")({
  head: ({ matches }) =>
    siteHead(
      "/about",
      {
        ar: {
          title: "فامي | عن فامي",
          description:
            "تعرف على فامي وطريقة حجز جليسات الأطفال ومحفظي القرآن ومدرسي اللغات أونلاين ودروس الموسيقى في المنزل",
        },
        en: {
          title: "About Famy | Babysitting, Quran, languages and in-home music",
          description:
            "Learn how Famy helps families book babysitters, Quran and language tutors online, and in-home music teachers.",
        },
      },
      siteLanguage(matches),
    ),
  component: About,
});

function About() {
  const { t } = useTranslation();
  const areas = useServiceAreas();
  return (
    <SiteLayout>
      <SiteSection className={siteSectionY}>
        <SitePageHero title={t("site.about.title")} lead={t("site.about.lead")} />
      </SiteSection>
      <SiteSection className="grid gap-5 pb-12 md:grid-cols-2 md:pb-14">
        <Block title={t("site.about.missionTitle")}>{t("site.about.missionBody")}</Block>
        <Block title={t("site.about.howTitle")}>{t("site.about.howBody")}</Block>
        <Block title={t("site.about.valuesTitle")}>
          <ul className="space-y-3">
            {["site.about.value1", "site.about.value2", "site.about.value3"].map((key) => (
              <li key={key} className="flex items-center gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand/10 text-brand-text">
                  <Check className="h-4 w-4" aria-hidden="true" />
                </span>
                {t(key)}
              </li>
            ))}
          </ul>
        </Block>
        {areas.length ? (
          <Block title={t("site.about.areasTitle")}>
            <p>{t("site.about.areasBody")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {areas.map((a) => (
                <span
                  key={a}
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-1.5 text-pro-14 font-bold text-foreground"
                >
                  <MapPin className="h-4 w-4 text-brand-text" aria-hidden="true" />
                  {a}
                </span>
              ))}
            </div>
          </Block>
        ) : null}
      </SiteSection>
    </SiteLayout>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={`p-7 md:p-8 ${siteContainer} ${sitePanel}`}>
      <h2 className="text-pro-20 font-extrabold md:text-pro-22">{title}</h2>
      <div className={`mt-3 ${siteBody}`}>{children}</div>
    </div>
  );
}
