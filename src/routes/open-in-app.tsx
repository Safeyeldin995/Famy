import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Smartphone } from "lucide-react";
import { SiteLayout, SiteSection } from "@/components/site/SiteLayout";
import { providerAppDeepLink, safeProviderTarget } from "@/lib/web/openInApp";
import { siteHeadPrivate, siteLanguage } from "@/lib/site/seo";

export const Route = createFileRoute("/open-in-app")({
  validateSearch: (search: Record<string, unknown>) => ({
    to: safeProviderTarget(search.to) ?? undefined,
  }),
  head: ({ matches }) =>
    siteHeadPrivate(
      "/open-in-app",
      {
        ar: {
          title: "افتح تطبيق فامي",
          description: "الصفحة دي بتوجّهك لتطبيق فامي لمقدمي الخدمة من المتصفح",
        },
        en: {
          title: "Open the Famy app",
          description: "This page opens the Famy provider app from your browser.",
        },
      },
      siteLanguage(matches),
    ),
  component: OpenInApp,
});

function OpenInApp() {
  const { t } = useTranslation();
  const { to } = Route.useSearch();
  const appLink = providerAppDeepLink(to ?? null);

  return (
    <SiteLayout>
      <SiteSection className="py-16 md:py-24">
        <div className="mx-auto max-w-xl rounded-3xl border border-border bg-surface p-8 text-center">
          <Smartphone className="mx-auto h-10 w-10 text-brand" aria-hidden />
          <h1 className="mt-4 text-pro-22 font-extrabold">{t("site.openInApp.title")}</h1>
          <p className="mt-3 text-pro-16 leading-relaxed text-muted-foreground">
            {t("site.openInApp.body")}
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <a
              href={appLink}
              className="focus-ring inline-flex min-h-12 items-center justify-center rounded-2xl bg-brand px-6 text-sm font-bold text-white"
            >
              {t("site.openInApp.open")}
            </a>
            <a
              href="/#download"
              className="focus-ring inline-flex min-h-12 items-center justify-center rounded-2xl border border-border px-6 text-sm font-bold"
            >
              {t("site.openInApp.download")}
            </a>
          </div>
        </div>
      </SiteSection>
    </SiteLayout>
  );
}
