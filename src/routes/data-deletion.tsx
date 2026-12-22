import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/site/LegalPage";
import { DATA_DELETION_DOC } from "@/lib/site/legalContent";
import { LEGAL_HEAD } from "@/lib/site/legalHead";
import { siteHead, siteLanguage } from "@/lib/site/seo";

export const Route = createFileRoute("/data-deletion")({
  head: ({ matches }) =>
    siteHead("/data-deletion", LEGAL_HEAD["data-deletion"], siteLanguage(matches)),
  component: DataDeletionPage,
});

function DataDeletionPage() {
  return (
    <LegalPage
      id="data-deletion"
      ar={DATA_DELETION_DOC.ar}
      en={DATA_DELETION_DOC.en}
      deleteAccountLink
    />
  );
}
