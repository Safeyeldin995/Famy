import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/site/LegalPage";
import { TERMS_DOC } from "@/lib/site/legalContent";
import { LEGAL_HEAD } from "@/lib/site/legalHead";
import { siteHead, siteLanguage } from "@/lib/site/seo";

export const Route = createFileRoute("/terms")({
  head: ({ matches }) => siteHead("/terms", LEGAL_HEAD["terms"], siteLanguage(matches)),
  component: TermsPage,
});

function TermsPage() {
  return <LegalPage id="terms" ar={TERMS_DOC.ar} en={TERMS_DOC.en} />;
}
