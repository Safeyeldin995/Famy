import { createFileRoute } from "@tanstack/react-router";
import { siteHeadPrivate, siteLanguage } from "@/lib/site/seo";
import { ProviderProfile } from "@/pages/provider.id";

export const Route = createFileRoute("/provider/$id")({
  // Shared links only: not indexed (the page has no public profile content for search).
  head: ({ matches, params }) =>
    siteHeadPrivate(
      `/provider/${params.id}`,
      {
        ar: {
          title: "مقدم خدمة على فامي | Famy",
          description:
            "شارك معك أحدهم ملف مقدم خدمة على فامي",
        },
        en: {
          title: "Famy provider profile",
          description:
            "Someone shared a Famy provider profile with you.",
        },
      },
      siteLanguage(matches),
    ),
  component: ProviderProfile,
});
