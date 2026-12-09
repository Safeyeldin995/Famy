import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Smartphone } from "lucide-react";
import { SiteLayout, SiteSection } from "@/components/site/SiteLayout";
import { appDeepLink, safeAppTarget } from "@/lib/web/openInApp";
import { siteHeadPrivate, siteLanguage } from "@/lib/site/seo";
import { v5Card } from "@/lib/web/v5Classes";

export const Route = createFileRoute("/open-in-app")({
  validateSearch: (search: Record<string, unknown>) => ({
    to: safeAppTarget(search.to) ?? undefined,
  }),
  head: ({ matches }) =>
    siteHeadPrivate(
      "/open-in-app",
      {
        ar: {
          title: "افتح تطبيق فامي",
          description: "تفتح هذه الصفحة الشاشة المطلوبة في تطبيق فامي",
        },
        en: {
          title: "Open the Famy app",
          description: "This page opens this screen in the Famy app.",
        },
      },
      siteLanguage(matches),
    ),
  component: OpenInApp,
});

function OpenInApp() {
  const { t } = useTranslation();
  const { to } = Route.useSearch();
  const appLink = appDeepLink(to ?? null);

  return (
    <SiteLayout>
      <SiteSection className="py-16 md:py-24">
        <div className={`mx-auto max-w-xl p-8 text-center ${v5Card}`}>
          <Smartphone className="mx-auto h-10 w-10 text-brand" aria-hidden />
          <h1 className="mt-4 text-pro-22 font-extrabold">{t("site.openInApp.title")}</h1>
          <p className="mt-3 text-pro-16 leading-relaxed text-muted-foreground">
            {t("site.openInApp.body")}
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <a href={appLink} className="site-btn-primary focus-ring min-h-[3.375rem] px-6">
              {t("site.openInApp.open")}
            </a>
            <a href="/#download" className="site-btn-secondary focus-ring min-h-[3.375rem] px-6">
              {t("site.openInApp.download")}
            </a>
          </div>
        </div>
      </SiteSection>
    </SiteLayout>
  );
}
