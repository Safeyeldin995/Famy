import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/site/LegalPage";
import { PRIVACY_DOC, LEGAL_HEAD } from "@/lib/site/legalContent";
import { siteHead, siteLanguage } from "@/lib/site/seo";

export const Route = createFileRoute("/privacy")({
  head: ({ matches }) => siteHead("/privacy", LEGAL_HEAD["privacy"], siteLanguage(matches)),
  component: PrivacyPage,
});

function PrivacyPage() {
  return <LegalPage id="privacy" ar={PRIVACY_DOC.ar} en={PRIVACY_DOC.en} />;
}
